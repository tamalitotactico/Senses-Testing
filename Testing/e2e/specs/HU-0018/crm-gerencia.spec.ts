import fs from "node:fs"
import path from "node:path"
import { test, expect, type Page, type Download } from "@playwright/test"
import ExcelJS from "exceljs"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { sql } from "../../support/db"
import { CATALOG, createPatient, MARKETING_FLAT, type CreatedPatient } from "../../support/data"
import { TESTING } from "../../../paths"

/**
 * Catálogo de Pruebas — HU-0018 (Acceso gerencial y exportación de datos de marketing)
 * Módulos A, B y C en el navegador: acceso por rol, ficha en solo lectura y exportación.
 * Los archivos descargados se guardan como evidencia en reports/downloads/HU-0018/.
 */
const DOWNLOADS = path.join(TESTING, "reports", "downloads", "HU-0018")

let surveyed: CreatedPatient
let structured: CreatedPatient
let own: CreatedPatient

test.beforeAll(async () => {
  surveyed = await createPatient({ marketing: true })
  own = await createPatient({ psychologist: true, marketing: true })
  // Encuesta enviada con el contrato estructurado de la API (catálogo), sin campos del formulario.
  structured = await createPatient({
    body: {
      intakeInfo: {
        referredByName: "Referido Estructurado QA",
        incomeRangeId: CATALOG.incomeRangeId(3),
        selections: [{ intakeOptionId: CATALOG.FACEBOOK }, { intakeOptionId: CATALOG.CON_TRABAJO }],
      },
    },
  })
})

const menu = (page: Page) => page.locator('[data-sidebar="menu-button"]')
const chip = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const isSelected = async (page: Page, name: string) => ((await chip(page, name).getAttribute("class")) ?? "").includes("bg-[#0B2035]")

const openFicha = async (page: Page, patient: CreatedPatient) => {
  await page.goto(`/patient/${patient.id}`)
  await expect(page.getByText("Información Comercial y Marketing")).toBeVisible()
}
const expand = async (page: Page, section: string) => {
  await page.getByRole("button", { name: section }).click()
  await page.waitForTimeout(400) // animación del acordeón
}

const saveDownload = async (download: Download, name: string) => {
  fs.mkdirSync(DOWNLOADS, { recursive: true })
  const file = path.join(DOWNLOADS, name)
  await download.saveAs(file)
  return file
}

/** CSV con todos los campos entre comillas (formato del frontend). */
const parseCsv = (text: string) =>
  text
    .replace(/^﻿/, "")
    .split("\n")
    .filter(Boolean)
    .map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replace(/""/g, '"')))

const exportFromPatients = async (page: Page) => {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    page.getByRole("button", { name: /exportar pacientes/i }).click(),
  ])
  return download
}

const totalPatients = async () => Number((await sql<{ n: string }>(`SELECT count(*) AS n FROM "Patient"`))[0].n)

test.describe("HU-0018 — Gerencia (lectura y exportación)", () => {
  test.use({ storageState: storageStateFor("admin") })

  test("TCN-PE-MKT-GER-003 — Gerencia entra a 'Pacientes (CRM)' en modo lectura (CA1)", async ({ page }, testInfo) => {
    await page.goto("/")
    await menu(page).filter({ hasText: "Pacientes (CRM)" }).click()
    await expect(page).toHaveURL(/\/patients$/)
    await expect(page.getByRole("button", { name: /exportar pacientes/i })).toBeVisible()
    await expect(page.getByRole("button", { name: /agregar nuevo paciente/i })).toHaveCount(0)
    await evidence(page, testInfo, "gerencia-listado-crm")
  })

  test("TCN-PE-MKT-GER-004 — Gerencia no puede entrar a crear pacientes", async ({ page }, testInfo) => {
    await page.goto("/patients/create")
    await expect(page.getByText("No tienes permisos para ver esta página")).toBeVisible()
    await evidence(page, testInfo, "gerencia-crear-denegado")
  })

  test("TCN-PE-MKT-GER-008 — Gerencia ve la encuesta de marketing del paciente (CA1)", async ({ page }, testInfo) => {
    await openFicha(page, surveyed)
    await expand(page, "Información Comercial y Marketing")
    expect(await isSelected(page, "Facebook")).toBe(true)
    expect(await isSelected(page, "Recomendación")).toBe(true)
    await expect(page.getByText(MARKETING_FLAT.whoReferred)).toBeVisible()
    await evidence(page, testInfo, "gerencia-ficha-marketing")
  })

  test("TCN-PE-MKT-GER-009 — Gerencia ve los datos socioeconómicos del paciente (CA1)", async ({ page }, testInfo) => {
    await openFicha(page, surveyed)
    await expand(page, "Información Socioeconómica")
    for (const text of ["Con trabajo", "Tecnología", "Mixto", MARKETING_FLAT.incomeRange]) {
      await expect(page.getByText(text, { exact: true }).first(), `No se ve "${text}"`).toBeVisible()
    }
    expect(await isSelected(page, "Yape")).toBe(true)
    await evidence(page, testInfo, "gerencia-ficha-socioeconomica")
  })

  test("TCN-PE-MKT-GER-010 — la ficha de Gerencia no tiene 'Editar'", async ({ page }, testInfo) => {
    await openFicha(page, surveyed)
    await expect(page.getByRole("button", { name: "Volver" })).toBeVisible()
    await expect(page.getByRole("button", { name: /editar/i })).toHaveCount(0)
    await evidence(page, testInfo, "gerencia-ficha-sin-editar")
  })

  test("TCN-PE-MKT-GER-035 — ninguna interacción de Gerencia en la ficha envía cambios", async ({ page }) => {
    const writes: string[] = []
    page.on("request", (request) => {
      if (["PUT", "POST", "PATCH", "DELETE"].includes(request.method()) && request.url().includes("/api/v1/patients")) {
        writes.push(`${request.method()} ${request.url()}`)
      }
    })
    await openFicha(page, surveyed)
    await expand(page, "Información Comercial y Marketing")
    await expect(chip(page, "Instagram")).toBeDisabled()
    await chip(page, "Instagram").click({ force: true })
    await page.getByRole("button", { name: "Información Comercial y Marketing" }).focus()
    await page.keyboard.press("Enter")
    await page.keyboard.press("Tab")
    await page.keyboard.press("Enter")
    await page.waitForTimeout(1000)
    expect(await isSelected(page, "Instagram")).toBe(false)
    expect(writes).toEqual([])
  })

  test("TCN-PE-MKT-GER-036 — encuesta registrada con el catálogo estructurado visible para Gerencia (CA1)", async ({ page }, testInfo) => {
    await openFicha(page, structured)
    await expand(page, "Información Comercial y Marketing")
    await evidence(page, testInfo, "gerencia-encuesta-estructurada")
    expect(await isSelected(page, "Facebook"), "El canal 'Facebook' está en la BD pero la ficha no lo muestra").toBe(true)
  })

  test("TCN-PE-MKT-GER-023 — la exportación descarga los datos comerciales de TODOS los pacientes (CA2)", async ({ page }, testInfo) => {
    await page.goto("/patients")
    const download = await exportFromPatients(page)
    const file = await saveDownload(download, "pacientes-exportado.csv")
    await testInfo.attach("pacientes-exportado", { path: file, contentType: "text/csv" })
    const [header, ...rows] = parseCsv(fs.readFileSync(file, "utf8"))
    for (const column of ["¿Cómo nos encontró?", "Situación laboral", "Rango aproximado de ingresos"]) expect(header).toContain(column)
    expect(rows).toHaveLength(await totalPatients())
    const row = rows.find((r) => r.includes(surveyed.dni))!
    expect(row[header.indexOf("¿Cómo nos encontró?")]).toBe(MARKETING_FLAT.howFoundUs)
  })

  test("TCN-PE-MKT-GER-021 — el archivo exportado es Excel (.xlsx) (CA2)", async ({ page }) => {
    await page.goto("/patients")
    const download = await exportFromPatients(page)
    expect(download.suggestedFilename(), "Se descarga un CSV").toMatch(/\.xlsx$/)
  })

  test("TCN-PE-MKT-GER-019 — la exportación respeta el filtro aplicado (CA2)", async ({ page }, testInfo) => {
    await page.goto("/patients")
    await page.getByPlaceholder("Buscar por DNI...").fill(surveyed.dni)
    await expect(page.locator("table tbody tr")).toHaveCount(1)
    await evidence(page, testInfo, "filtro-antes-de-exportar")
    const download = await exportFromPatients(page)
    const file = await saveDownload(download, "pacientes-filtrado.csv")
    const rows = parseCsv(fs.readFileSync(file, "utf8")).slice(1)
    expect(rows.length, `Con el filtro DNI=${surveyed.dni} se exportaron ${rows.length} pacientes`).toBe(1)
  })

  test("TCN-PE-MKT-GER-024 — la exportación no hace una petición por paciente (N+1)", async ({ page }, testInfo) => {
    const perPatient: string[] = []
    page.on("request", (request) => {
      if (/\/api\/v1\/patients\/[0-9a-f-]{36}$/.test(request.url())) perPatient.push(request.url())
    })
    await page.goto("/patients")
    const started = Date.now()
    await exportFromPatients(page)
    const seconds = (Date.now() - started) / 1000
    const total = await totalPatients()
    testInfo.annotations.push({ type: "rendimiento", description: `${perPatient.length} GET /patients/:id para ${total} pacientes en ${seconds}s` })
    expect(perPatient.length, `${perPatient.length} peticiones individuales para ${total} pacientes`).toBeLessThan(total)
  })

  test("TCN-PE-MKT-GER-022 — existe exportación a PDF de los datos consolidados (CA2)", async ({ page }, testInfo) => {
    await page.goto("/patients")
    await expect(page.getByRole("button", { name: /exportar pacientes/i })).toBeVisible()
    await evidence(page, testInfo, "opciones-de-exportacion")
    await expect(page.getByRole("button", { name: /pdf/i }), "No hay opción de exportar a PDF").toBeVisible({ timeout: 3000 })
  })

  test("TCN-PE-MKT-GER-025 — el Excel de Historias Clínicas incluye los datos comerciales (CA2)", async ({ page }, testInfo) => {
    await page.goto("/clinical-histories")
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      page.getByRole("button", { name: /exportar pacientes/i }).click(),
    ])
    const file = await saveDownload(download, "historias-clinicas-pacientes.xlsx")
    await testInfo.attach("historias-clinicas-pacientes", { path: file })
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.readFile(file)
    const headers = workbook.getWorksheet("Pacientes")!.getRow(1).values as string[]
    for (const column of ["Comparo otros centros", "Referido por", "Nota de atraccion", "Rango de ingresos", "Intake - Como nos conocio"]) {
      expect(headers).toContain(column)
    }
  })
})

test.describe("HU-0018 — Psicólogo (restricción CA3)", () => {
  test.use({ storageState: storageStateFor("psychologist") })

  test("TCN-PE-MKT-GER-005 — el Psicólogo no entra al listado ni a la ficha de pacientes", async ({ page }, testInfo) => {
    await page.goto("/patients")
    await expect(page.getByText("No tienes permisos para ver esta página")).toBeVisible()
    await page.goto(`/patient/${own.id}`)
    await expect(page.getByText("No tienes permisos para ver esta página")).toBeVisible()
    await evidence(page, testInfo, "psicologo-ficha-denegada")
  })

  test("TCN-PE-MKT-GER-014 — las pantallas del Psicólogo no muestran datos comerciales", async ({ page }, testInfo) => {
    await page.goto("/my-patients")
    await expect(page.getByText(own.dni).first()).toBeVisible()
    await page.goto(`/clinical-history/${own.clinicalHistoryId}`)
    await expect(page.getByText(own.dni).first()).toBeVisible()
    await evidence(page, testInfo, "psicologo-historia-sin-marketing")
    const body = await page.locator("body").innerText()
    for (const forbidden of ["¿Cómo nos encontró?", "Rango aproximado de ingresos", MARKETING_FLAT.whoReferred, MARKETING_FLAT.incomeRange]) {
      expect(body, `El psicólogo ve "${forbidden}"`).not.toContain(forbidden)
    }
  })
})

test.describe("HU-0018 — Admisión (regresión)", () => {
  test.use({ storageState: storageStateFor("admission") })

  test("TCN-PE-MKT-GER-006 — Admisión conserva crear y editar con la encuesta visible", async ({ page }, testInfo) => {
    await page.goto("/patients")
    await expect(page.getByRole("button", { name: /agregar nuevo paciente/i })).toBeVisible()
    await openFicha(page, surveyed)
    await expect(page.getByRole("button", { name: /editar/i })).toBeVisible()
    await evidence(page, testInfo, "admision-ficha-editable")
  })
})

for (const role of ["cashier", "hr"] as const) {
  test.describe(`HU-0018 — ${role} sin acceso a pacientes`, () => {
    test.use({ storageState: storageStateFor(role) })

    test(`TCN-PE-MKT-GER-038 — ${role} no ve 'Pacientes' en el menú ni entra a /patients`, async ({ page }, testInfo) => {
      await page.goto("/")
      await expect(menu(page).first()).toBeVisible()
      await expect(menu(page).filter({ hasText: /pacientes/i })).toHaveCount(0)
      await page.goto("/patients")
      await expect(page.getByText("No tienes permisos para ver esta página")).toBeVisible()
      await evidence(page, testInfo, `${role}-sin-acceso-pacientes`)
    })
  })
}
