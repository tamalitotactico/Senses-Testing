import { test, expect } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"

/** Catálogo de Pruebas — HU-0015 · pantallas del rol Caja y Registro (y alta del rol por Gerencia). */
test.describe("Gerencia", () => {
  test.use({ storageState: storageStateFor("admin") })
  test("TCN-PE-CAJ-CAJ-004 — el alta de usuarios ofrece el rol 'Caja y Registro' (CA1)", async ({ page }, testInfo) => {
    await hideDevtools(page)
    await page.goto("/create-user")
    await page.getByText(/rol/i).first().waitFor()
    const combo = page.getByRole("combobox").filter({ hasText: /rol|seleccion/i }).first()
    if (await combo.count()) await combo.click()
    await evidence(page, testInfo, "HU-0015 roles en alta de usuario")
    await expect(page.getByText("Caja y Registro", { exact: true }).first()).toBeVisible()
  })
})

test.describe("Caja", () => {
  test.use({ storageState: storageStateFor("cashier") })
  test.beforeEach(({ page }) => hideDevtools(page))

  test("TCN-PE-CAJ-CAJ-005 — Caja entra y ve Ingresos, Egresos, Inventario y Reportes en su menú (CA2–CA4)", async ({ page }, testInfo) => {
    await page.goto("/")
    const menu = page.locator('[data-sidebar="menu-button"]')
    await expect(menu.first()).toBeVisible()
    const textos = (await menu.allInnerTexts()).join(" | ")
    await evidence(page, testInfo, "HU-0015 menu caja")
    for (const opcion of [/ingreso/i, /egreso/i, /inventario/i, /reporte/i]) expect(textos, `menú: ${textos}`).toMatch(opcion)
  })

  test("TCN-PE-CAJ-CAJ-014 — Caja consulta los reportes (CA4)", async ({ page }) => {
    await page.goto("/reports")
    await expect(page.getByText("No tienes permisos para ver esta página")).toHaveCount(0)
    await expect(page.getByRole("heading").first()).toBeVisible()
  })

  test("TCN-PE-CAJ-CAJ-015 — Caja ve el listado de egresos (CA3)", async ({ page }) => {
    await page.goto("/admin-expenses")
    await expect(page.getByText(/Libro de Egresos/).first()).toBeVisible()
  })

  test("TCN-PE-CAJ-CAJ-024 — Caja no entra al dashboard, historias clínicas ni auditoría (CA5)", async ({ page }) => {
    for (const ruta of ["/dashboard", "/clinical-histories", "/audit-logs"]) {
      await page.goto(ruta)
      await expect(page.getByText("No tienes permisos para ver esta página"), ruta).toBeVisible()
    }
  })
})
