import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { sql } from "../../support/db"
import { PREFIJO_FIN, limpiarFinanzas, pacienteFin, psicologoQA } from "../../support/finanzas"

/**
 * Catálogo de Pruebas — HU-0021 · Módulos B (014) y C (017, 018) en la pantalla de Gerencia.
 * Día sembrado: una cita DONE de 1 h de un psicólogo QA. Período "Personalizado" = ese día.
 */
test.use({ storageState: storageStateFor("admin") })
test.afterAll(limpiarFinanzas)

const DIA = "2017-03-15"
let consultorio: string

test.beforeAll(async () => {
  const psico = await psicologoQA()
  const paciente = await pacienteFin()
  const [o] = await sql<{ id: string; name: string }>(`SELECT id, name FROM "Office" ORDER BY "createdAt" LIMIT 1`)
  consultorio = o.name
  await sql(`DELETE FROM "Appointment" WHERE reason = $1`, [`${PREFIJO_FIN} dashboard-ui`])
  await sql(
    `INSERT INTO "Appointment" (id, "startDate", "endDate", reason, status, "officeId", "userId", "patientId", type, "createdAt", "updatedAt")
     VALUES (gen_random_uuid()::text, $1, $2, $3, 'DONE', $4, $5, $6, 'PARTICULAR', now(), now())`,
    [new Date(`${DIA}T10:00:00-05:00`), new Date(`${DIA}T11:00:00-05:00`), `${PREFIJO_FIN} dashboard-ui`, o.id, psico.id, paciente.id]
  )
})

async function abrir(page: Page, desde: string, hasta: string) {
  await hideDevtools(page)
  await page.goto("/")
  const periodo = page.getByLabel("Período")
  await expect(periodo).toBeVisible()
  await periodo.selectOption("custom")
  await page.getByLabel("Hasta").fill(hasta)
  await page.getByLabel("Desde").fill(desde)
  await page.waitForLoadState("networkidle")
}
const tarjeta = async (page: Page, titulo: string) =>
  Number((await page.getByText(titulo, { exact: true }).locator("xpath=..").textContent())!.replace(titulo, "").replace(/[^\d.]/g, ""))

test("TCN-PE-DSH-GER-014 — un rango sin actividad muestra indicadores en 0 y 'Sin datos' en los gráficos (CA3)", async ({ page }, testInfo) => {
  await abrir(page, "2015-02-01", "2015-02-02")
  await evidence(page, testInfo, "HU-0021 rango sin datos")
  expect(await tarjeta(page, "Número de horas de trabajo al mes"), "horas del rango vacío").toBe(0)
  await expect(page.getByText(/sin datos|no hay datos/i).first(), "los gráficos vacíos no lo indican").toBeVisible()
})

test("TCN-PE-DSH-GER-017 — psicólogo y consultorio combinados: los indicadores reflejan la combinación (CA2)", async ({ page }) => {
  await abrir(page, DIA, DIA)
  expect(await tarjeta(page, "Número de horas de trabajo al mes"), "precondición: sin filtros el día sembrado muestra 1 h").toBe(1)
  await page.getByLabel("Psicólogo").selectOption({ label: "Psychologist User" })
  await page.getByLabel("Consultorio").selectOption({ label: consultorio })
  await page.waitForLoadState("networkidle")
  expect(await tarjeta(page, "Número de horas de trabajo al mes"), "Psychologist User no tiene citas ese día").toBe(0)
})

test("TCN-PE-DSH-GER-018 — volver a 'Todos' restablece los totales del período (CA2)", async ({ page }) => {
  await abrir(page, DIA, DIA)
  const sinFiltro = await tarjeta(page, "Número de horas de trabajo al mes")
  await page.getByLabel("Psicólogo").selectOption({ label: "Psychologist User" })
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Psicólogo").selectOption({ label: "Todos" })
  await page.waitForLoadState("networkidle")
  expect(await tarjeta(page, "Número de horas de trabajo al mes")).toBe(sinFiltro)
})
