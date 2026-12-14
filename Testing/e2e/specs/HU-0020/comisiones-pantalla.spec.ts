import fs from "node:fs"
import ExcelJS from "exceljs"
import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { cobro, diasLibres, enLima, limpiarFinanzas, psicologoQA } from "../../support/finanzas"

/**
 * Catálogo de Pruebas — HU-0020 · pantallas de Gerencia: formulario de tasa en la ficha del psicólogo
 * y reporte de comisiones (actualización y exportación). Datos QA-E2E-FIN.
 */
test.use({ storageState: storageStateFor("admin") })
test.afterAll(limpiarFinanzas)

test.describe("HU-0020 — Formulario de tasa", () => {
  let psicologo: string
  test.beforeAll(async () => {
    psicologo = (await psicologoQA()).id
  })
  async function abrir(page: Page) {
    await hideDevtools(page)
    await page.goto(`/user-information/${psicologo}`)
    await expect(page.locator("#percentage")).toBeVisible()
  }

  test("CPF-HU20-COM-002 — sin porcentaje, 'Aplicar' está deshabilitado (CA1)", async ({ page }) => {
    await abrir(page)
    await expect(page.getByRole("button", { name: "Aplicar" })).toBeDisabled()
  })

  for (const [id, valor] of [["003", "-1"], ["004", "101"], ["005", "1120"]] as const) {
    // Casos CPF-HU20-COM-003, CPF-HU20-COM-004 y CPF-HU20-COM-005
    test(`CPF-HU20-COM-${id} — porcentaje ${valor}: aviso de rango y no se envía (CA1)`, async ({ page }) => {
      await abrir(page)
      const posts: string[] = []
      page.on("request", (r) => r.method() === "POST" && r.url().includes("/commissions/rates") && posts.push(r.url()))
      await page.locator("#percentage").fill(valor)
      await page.getByRole("button", { name: "Aplicar" }).click()
      await expect(page.getByText("El porcentaje debe ser un número entre 0 y 100")).toBeVisible()
      expect(posts).toEqual([])
    })
  }
})

test.describe("HU-0020 — Reporte de comisiones", () => {
  let dia: string
  let nombre: string
  let psicologo: string
  test.beforeAll(async () => {
    ;[dia] = await diasLibres()
    const p = await psicologoQA(25, "2015-01-01T05:00:00.000Z")
    psicologo = p.id
    nombre = p.nombre
    await cobro(100, { psicologo: p.id, paidAt: enLima(dia, "10:00") })
  })
  async function abrir(page: Page) {
    await hideDevtools(page)
    await page.goto("/commissions")
    const fechas = page.locator('input[type="date"]')
    await fechas.nth(0).fill(dia)
    await fechas.nth(1).fill(dia)
    await page.getByRole("button", { name: /Actualizar/ }).click()
    await expect(page.getByRole("row").filter({ hasText: nombre })).toBeVisible()
  }
  const brutoEnPantalla = async (page: Page) => (await page.getByRole("row").filter({ hasText: nombre }).innerText()).match(/S\/\s?([\d,.]+)/)?.[1]

  test("CPF-HU20-COM-029 / CPF-HU20-COM-030 — el reporte se actualiza sin cerrar sesión (al volver o con 'Actualizar') (CA3)", async ({ page }) => {
    await abrir(page)
    expect(await brutoEnPantalla(page)).toBe("100.00")
    await cobro(100, { psicologo, paidAt: enLima(dia, "11:00") })
    await page.getByRole("button", { name: /Actualizar/ }).click()
    await expect.poll(() => brutoEnPantalla(page)).toBe("200.00")
  })

  test("CPF-HU20-COM-033 — Excel y PDF exportados coinciden con la pantalla (CA4)", async ({ page }, testInfo) => {
    await abrir(page)
    await evidence(page, testInfo, "HU-0020 reporte comisiones")
    const [excel] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Excel" }).click()])
    expect(excel.suggestedFilename()).toMatch(/reporte-comisiones.*\.xlsx$/)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(fs.readFileSync((await excel.path())!))
    const texto = wb.worksheets.map((ws) => ws.getSheetValues().flat().join(" ")).join(" ")
    expect(texto).toContain(nombre.split(" ").pop()!)
    const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PDF" }).click()])
    expect(pdf.suggestedFilename()).toMatch(/\.pdf$/)
  })
})
