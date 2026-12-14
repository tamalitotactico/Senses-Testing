import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../../fixtures/evidence"
import { storageStateFor } from "../../../fixtures/users"
import { approvedExpense, defecto, money, reproduce, hideDevtools } from "../../../support/hallazgos"

/**
 * Catálogo de Defectos — Admin y Admisión · Módulo: Dashboard Financiero (Gerente) · Navegador
 * Causa común de 001/002: el backend devuelve el tipo de egreso como FIXED/VARIABLE/ASSET y
 * Front/src/features/financial-dashboard/api/financialApi.ts lo compara con "Fijo"/"Variable"/"Activo".
 */
const openDashboard = async (page: Page) => {
  await page.goto("/financial-dashboard")
  await expect(page.getByText("Egresos por tipo")).toBeVisible()
  await expect(page.getByText(/^Egresos Aprobados$/i)).toBeVisible()
  await page.waitForLoadState("networkidle")
}

/** Monto del KPI cuyo título es `title` (p. ej. "Egresos Aprobados"). */
const kpi = async (page: Page, title: RegExp) =>
  money(await page.getByText(title).locator("xpath=following-sibling::p[1]").textContent())

test.describe("Gerente — Dashboard Financiero (UI)", () => {
  test.use({ storageState: storageStateFor("admin") })
  test.beforeEach(({ page }) => hideDevtools(page))

  test("BUG-GER-001 — 'Egresos por tipo' suma los egresos aprobados del período", async ({ page }, testInfo) => {
    reproduce("BUG-GER-001", "las tarjetas Fijo/Variable/Activo quedan en S/ 0.00 con egresos aprobados")
    await test.step("Precondición: Admisión registra un egreso VARIABLE de S/ 25.00 y Caja lo aprueba", async () => {
      await approvedExpense(25)
    })
    await test.step("1. Gerente abre 'Dashboard Financiero' (período: Mes actual)", async () => {
      await openDashboard(page)
    })
    await test.step("Esperado: la suma de las tarjetas de 'Egresos por tipo' = KPI 'Egresos Aprobados'", async () => {
      const approved = await kpi(page, /^Egresos Aprobados$/i)
      const card = page.getByRole("heading", { name: "Egresos por tipo" }).locator("xpath=..")
      const amounts = await card.locator("p.text-xl").allTextContents()
      const byType = amounts.reduce((sum, text) => sum + money(text), 0)
      await evidence(page, testInfo, "BUG-GER-001 egresos por tipo")
      expect(approved).toBeGreaterThan(0)
      expect(byType, defecto("BUG-GER-001", `KPI = S/ ${approved.toFixed(2)} pero las tarjetas suman S/ ${byType.toFixed(2)}`)).toBeCloseTo(approved, 2)
    })
  })

  test("BUG-GER-002 — 'Flujo de Fondos' descuenta los egresos en cada día y cuadra con el saldo", async ({ page }, testInfo) => {
    reproduce("BUG-GER-002", "la columna 'Total egresos' de cada día queda en 0 y el saldo final no cuadra")
    await test.step("Precondición: un egreso aprobado de S/ 25.00 en el período", async () => {
      await approvedExpense(25)
    })
    await test.step("1. Gerente abre 'Dashboard Financiero' y baja a 'Flujo de Fondos'", async () => {
      await openDashboard(page)
      await page.getByRole("heading", { name: "Flujo de Fondos" }).scrollIntoViewIfNeeded()
    })
    await test.step("Esperado: suma de 'Total egresos' por día = 'Total egresos' del pie de la tabla", async () => {
      const table = page.getByRole("heading", { name: "Flujo de Fondos" }).locator("xpath=../..")
      const perDay = (await table.locator("tbody tr td:nth-child(7)").allTextContents()).reduce((sum, text) => sum + money(text), 0)
      const footer = money(await table.getByText("Total egresos:").locator("span").textContent())
      await evidence(page, testInfo, "BUG-GER-002 flujo de fondos")
      expect(footer).toBeGreaterThan(0)
      expect(perDay, defecto("BUG-GER-002", `las filas suman S/ ${perDay.toFixed(2)} y el pie dice S/ ${footer.toFixed(2)}`)).toBeCloseTo(footer, 2)
    })
  })

  test("BUG-GER-003 — los movimientos se agrupan por la fecha de Lima, no por la fecha UTC", async ({ page }, testInfo) => {
    reproduce("BUG-GER-003", "un egreso de las 21:30 (Lima) aparece con la fecha del día siguiente")
    // Un día del mes actual lejos de hoy, para que ningún otro movimiento de la corrida caiga en él.
    const now = new Date()
    const limaDay = now.getUTCDate() > 15 ? 5 : 25
    const year = now.getUTCFullYear()
    const month = now.getUTCMonth()
    const at = new Date(Date.UTC(year, month, limaDay + 1, 2, 30)).toISOString() // = día limaDay, 21:30 en Lima
    const label = (day: number) => `${String(day).padStart(2, "0")}/${String(month + 1).padStart(2, "0")}/${year}`

    await test.step(`Precondición: egreso aprobado registrado el ${label(limaDay)} a las 21:30 (hora de Lima)`, async () => {
      await approvedExpense(15, at)
    })
    await test.step("1. Gerente abre 'Dashboard Financiero' y revisa las fechas de 'Flujo de Fondos'", async () => {
      await openDashboard(page)
      await page.getByRole("heading", { name: "Flujo de Fondos" }).scrollIntoViewIfNeeded()
    })
    await test.step(`Esperado: hay una fila ${label(limaDay)} y ninguna ${label(limaDay + 1)}`, async () => {
      const dates = await page.getByRole("heading", { name: "Flujo de Fondos" }).locator("xpath=../..").locator("tbody tr td:nth-child(1)").allTextContents()
      await evidence(page, testInfo, "BUG-GER-003 fechas del flujo")
      expect(dates, defecto("BUG-GER-003", `fechas mostradas: ${dates.join(", ")}`)).toContain(label(limaDay))
      expect(dates).not.toContain(label(limaDay + 1))
    })
  })
})
