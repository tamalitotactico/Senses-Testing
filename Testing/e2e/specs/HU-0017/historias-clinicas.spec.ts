import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { sql } from "../../support/db"
import { createPatient, ensureClinicalHistories, freeDniFragment, maxDisplayInt, uniqueDni } from "../../support/data"

/**
 * Catálogo de Pruebas — HU-0017 (Formato de nomenclatura correlativa de Historias Clínicas)
 * Módulo D: flujo en el navegador — Gerencia, Admisión y Psicólogo.
 */
const rows = (page: Page) => page.locator("table tbody tr")
const cellTexts = (page: Page, column: number) => rows(page).locator(`td:nth-child(${column})`).allInnerTexts()
const searchBox = (page: Page) => page.getByPlaceholder(/buscar/i)

const openList = async (page: Page) => {
  await page.goto("/clinical-histories")
  await expect(page.getByRole("columnheader", { name: "N° Historia" })).toBeVisible()
  await expect(rows(page).first()).toBeVisible()
}

const search = async (page: Page, text: string) => {
  await searchBox(page).click()
  await searchBox(page).clear()
  await searchBox(page).pressSequentially(text)
  await page.getByRole("button", { name: "Buscar", exact: true }).click()
  await page.waitForLoadState("networkidle")
}

test.describe("HU-0017 — Gerencia en Historias Clínicas", () => {
  test.use({ storageState: storageStateFor("admin") })

  test("TCN-PE-HCL-GER-029 — la tabla muestra correlativo HC-n y DNI (CA1)", async ({ page }, testInfo) => {
    await openList(page)
    const headers = (await page.getByRole("columnheader").allInnerTexts()).map((h) => h.trim()).filter(Boolean)
    expect(headers.slice(0, 4)).toEqual(["N° Historia", "DNI", "Paciente", "Psicólogo"])
    for (const code of await cellTexts(page, 1)) expect(code).toMatch(/^HC-\d+$/)
    for (const dni of await cellTexts(page, 2)) expect(dni).toMatch(/^(\d{8}|Sin DNI)$/)
    await evidence(page, testInfo, "tabla-correlativo-y-dni")
  })

  test("TCN-PE-HCL-GER-030 — buscar por DNI exacto (CA2)", async ({ page }, testInfo) => {
    const patient = await createPatient()
    await openList(page)
    await search(page, patient.dni)
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText(patient.dni)
    await expect(rows(page).first()).toContainText(`HC-${patient.displayInt}`)
    await evidence(page, testInfo, "busqueda-dni-exacto")
  })

  test("TCN-PE-HCL-GER-031 — buscar por DNI parcial (CA2)", async ({ page }, testInfo) => {
    const patient = await createPatient()
    const fragment = patient.dni.slice(2, 6)
    await openList(page)
    await search(page, fragment)
    const dnis = await cellTexts(page, 2)
    expect(dnis.length).toBeGreaterThan(0)
    for (const dni of dnis) expect(dni).toContain(fragment)
    await evidence(page, testInfo, "busqueda-dni-parcial")
  })

  test("TCN-PE-HCL-GER-038 — el buscador acepta escribir el código 'HC-1' (CA2)", async ({ page }, testInfo) => {
    await openList(page)
    await searchBox(page).pressSequentially("HC-1")
    await evidence(page, testInfo, "buscador-codigo-hc")
    await expect(searchBox(page), `El campo es type="${await searchBox(page).getAttribute("type")}"`).toHaveValue("HC-1")
  })

  test("TCN-PE-HCL-GER-032 — buscar por código correlativo 'HC-n' (CA2)", async ({ page }, testInfo) => {
    const patient = await createPatient()
    await openList(page)
    await search(page, `HC-${patient.displayInt}`)
    await evidence(page, testInfo, "busqueda-por-codigo")
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first().locator("td").first()).toHaveText(`HC-${patient.displayInt}`)
  })

  test("TCN-PE-HCL-GER-036 — DNI inexistente muestra 'No hay resultados.'", async ({ page }, testInfo) => {
    const dni = await uniqueDni("99")
    await openList(page)
    await search(page, dni)
    await expect(page.getByText("No hay resultados.")).toBeVisible()
    await evidence(page, testInfo, "dni-inexistente")
  })

  test("TCN-PE-HCL-GER-037 — un paciente nuevo toma el siguiente correlativo (CA3)", async ({ page }, testInfo) => {
    const before = await maxDisplayInt()
    const patient = await createPatient()
    await openList(page)
    await search(page, patient.dni)
    await expect(rows(page).first().locator("td").first()).toHaveText(`HC-${before + 1}`)
    await evidence(page, testInfo, "paciente-nuevo-siguiente-correlativo")
  })

  test("TCN-PE-HCL-GER-033 — orden cronológico estricto entre páginas (CA3)", async ({ page }, testInfo) => {
    await ensureClinicalHistories(12)
    const [oldest] = await sql<{ displayInt: number }>(`SELECT "displayInt" FROM "ClinicalHistory" ORDER BY "displayInt" LIMIT 1`)
    // Condición real: cualquier UPDATE de la fila la mueve de posición física (MVCC de PostgreSQL).
    await sql(`UPDATE "ClinicalHistory" SET "updatedAt" = now() WHERE "displayInt" = $1`, [oldest.displayInt])
    await openList(page)
    const page1 = (await cellTexts(page, 1)).map((c) => Number(c.replace("HC-", "")))
    await evidence(page, testInfo, "orden-pagina-1")
    await page.getByRole("button", { name: /ir a la siguiente p[aá]gina/i }).click()
    await page.waitForLoadState("networkidle")
    const page2 = (await cellTexts(page, 1)).map((c) => Number(c.replace("HC-", "")))
    const all = [...page1, ...page2]
    expect(page1[0], `La tabla empieza en HC-${page1[0]} en vez de HC-${oldest.displayInt}`).toBe(oldest.displayInt)
    expect(all).toEqual([...all].sort((a, b) => a - b))
    expect(new Set(all).size).toBe(all.length)
  })

  test.describe("paginación de resultados de búsqueda", () => {
    let fragment = ""
    test.beforeAll(async () => {
      fragment = await freeDniFragment(5)
      for (let i = 0; i < 12; i++) await createPatient({ dni: `${fragment}${String(i).padStart(3, "0")}` })
    })

    test("TCN-PE-HCL-GER-039 — la página 2 de una búsqueda sigue filtrada (CA2)", async ({ page }, testInfo) => {
      await openList(page)
      await search(page, fragment)
      await expect(rows(page)).toHaveCount(10)
      await page.getByRole("button", { name: /ir a la siguiente p[aá]gina/i }).click()
      await page.waitForLoadState("networkidle")
      await evidence(page, testInfo, "busqueda-pagina-2")
      const dnis = await cellTexts(page, 2)
      expect(dnis, "La página 2 muestra el listado completo, sin el filtro de búsqueda").toHaveLength(2)
      for (const dni of dnis) expect(dni).toContain(fragment)
    })
  })
})

test.describe("HU-0017 — Admisión (actor de la HU)", () => {
  test.use({ storageState: storageStateFor("admission") })

  test("TCN-PE-HCL-GER-034 — Admisión accede a Historias Clínicas con correlativo y DNI", async ({ page }, testInfo) => {
    await page.goto("/")
    await expect(page.locator('[data-sidebar="menu-button"]').first()).toBeVisible()
    await evidence(page, testInfo, "menu-admision")
    await expect(
      page.locator('[data-sidebar="menu-button"]', { hasText: /historias cl[ií]nicas/i }),
      "El menú de Admisión no tiene 'Historias clínicas'"
    ).toHaveCount(1)
    await page.goto("/clinical-histories")
    await evidence(page, testInfo, "admision-en-historias-clinicas")
    await expect(page.getByRole("columnheader", { name: "N° Historia" })).toBeVisible()
  })
})

test.describe("HU-0017 — Psicólogo", () => {
  test.use({ storageState: storageStateFor("psychologist") })

  test("TCN-PE-HCL-GER-035 — el Psicólogo no accede al listado general", async ({ page }, testInfo) => {
    await page.goto("/clinical-histories")
    await expect(page.getByText("No tienes permisos para ver esta página")).toBeVisible()
    await evidence(page, testInfo, "psicologo-acceso-denegado")
  })
})
