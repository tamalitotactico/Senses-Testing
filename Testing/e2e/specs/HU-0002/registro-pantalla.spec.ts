import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { sql } from "../../support/db"
import { createPatient, uniqueDni } from "../../support/data"
import { purgarPacientes } from "../../support/limpieza"

/**
 * Catálogo de Pruebas — HU-0002 · Módulos C y D: el formulario de alta de pacientes en el navegador
 * contra el backend real. 019 y 020 (catalogados como unitarias de frontend) se prueban aquí con la
 * respuesta real de la API. Pacientes QA-E2E-TEL, borrados al terminar.
 */
const PREFIJO = "QA-E2E-TEL"
test.use({ storageState: storageStateFor("admission") })
test.setTimeout(120_000)
test.afterAll(async () => {
  await purgarPacientes((await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE "firstName" LIKE '${PREFIJO}%'`)).map((r) => r.id))
})

const campo = (page: Page, etiqueta: string) => page.locator("div").filter({ has: page.getByText(etiqueta, { exact: true }) }).last()
async function elegir(page: Page, etiqueta: string, opcion?: string) {
  await campo(page, etiqueta).getByRole("combobox").click()
  const opciones = page.getByRole("option")
  await expect(opciones.first()).toBeVisible()
  await (opcion ? opciones.filter({ hasText: opcion }).first() : opciones.first()).click()
}

async function llenarAlta(page: Page, dni: string, telefono: string) {
  await hideDevtools(page)
  await page.goto("/patients/create")
  await page.locator("#firstName").fill(`${PREFIJO} Hermano`)
  await page.locator("#lastName").fill(`Paciente ${dni}`)
  await page.locator("#dni").fill(dni)
  await elegir(page, "Género")
  // Fecha con el calendario emergente (abre en enero de 2000): se elige el día 15.
  await page.getByRole("button", { name: "Seleccionar fecha" }).click()
  await page.locator('[role="grid"] button').filter({ hasText: /^15$/ }).first().click()
  await page.locator("#educationLevel").fill("Primaria")
  await page.locator("#birthPlace").fill("Arequipa")
  await page.locator("#occupation").fill("Estudiante")
  await elegir(page, "Estado civil")
  await page.locator("#occupationLocation").fill("Colegio")
  await page.locator("#phoneNumber").fill(telefono)
  await page.locator("#address").fill("Av. Pruebas 123")
  await elegir(page, "Región")
  await elegir(page, "Provincia")
  await elegir(page, "Distrito")
}

async function registrar(page: Page) {
  const respuesta = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/v1/patients")
  await page.getByRole("button", { name: "Registrar paciente" }).click()
  const consentimiento = page.getByRole("checkbox", { name: /tratamiento de mis datos/i })
  if (await consentimiento.isVisible({ timeout: 2000 }).catch(() => false)) {
    await consentimiento.check()
    await page.getByRole("button", { name: "Registrar paciente" }).click()
  }
  return respuesta
}

test("TCN-PE-TEL-ADM-019 / TCN-PE-TEL-ADM-021 — Admisión registra a un hermano con el celular de otro paciente (CA1, CA3)", async ({ page }, testInfo) => {
  const existente = await createPatient({ body: { firstName: PREFIJO } })
  const [{ phoneNumber }] = await sql<{ phoneNumber: string }>(`SELECT "phoneNumber" FROM "Patient" WHERE id = $1`, [existente.id])
  const dni = await uniqueDni("5")
  await llenarAlta(page, dni, phoneNumber)
  const r = await registrar(page)
  expect(r.status(), await r.text()).toBe(201)
  await expect(campo(page, "Teléfono").getByText(/tel[eé]fono/i).and(page.locator(".text-red-500, .text-destructive")), "el teléfono repetido muestra un error").toHaveCount(0)
  await expect(page).toHaveURL(/\/patients\/?$/)
  await evidence(page, testInfo, "HU-0002 hermano registrado")
  expect((await sql(`SELECT 1 FROM "Patient" WHERE "phoneNumber" = $1`, [phoneNumber])).length).toBeGreaterThanOrEqual(2)
})

test("TCN-PE-TEL-ADM-020 / TCN-PE-TEL-ADM-022 — un DNI existente se rechaza con un mensaje que lo explica y se conservan los datos (CA2)", async ({ page }, testInfo) => {
  const existente = await createPatient({ body: { firstName: PREFIJO } })
  await llenarAlta(page, existente.dni, "987650001")
  const r = await registrar(page)
  expect([400, 409]).toContain(r.status())
  await page.waitForTimeout(800)
  await evidence(page, testInfo, "HU-0002 dni duplicado")
  await expect(page.getByText(/DNI.*(registrado|existe)|(registrado|existe).*DNI/i).first(), "la pantalla no explica que el DNI ya existe").toBeVisible()
  await expect(page.locator("#firstName")).toHaveValue(`${PREFIJO} Hermano`)
})
