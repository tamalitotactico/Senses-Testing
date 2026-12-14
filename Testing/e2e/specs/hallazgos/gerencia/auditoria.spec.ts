import { test, expect } from "@playwright/test"
import { evidence } from "../../../fixtures/evidence"
import { storageStateFor } from "../../../fixtures/users"
import { apiAs } from "../../../support/api"
import { approvedExpense, defecto, reproduce, hideDevtools } from "../../../support/hallazgos"

/**
 * Catálogo de Defectos — Admin y Admisión · Módulo: Auditoría Contable (Gerente) · Navegador + API
 * La pantalla promete "Registro histórico inalterable de todos los movimientos de caja, comisiones
 * y citas", pero el backend solo escribe auditoría en ingresos/recibos (features/accounting/service.ts):
 * crear, aprobar o eliminar egresos no deja rastro.
 */
test.describe("Gerente — Auditoría Contable", () => {
  test.use({ storageState: storageStateFor("admin") })
  test.beforeEach(({ page }) => hideDevtools(page))

  test("BUG-GER-004 — registrar y aprobar un egreso queda en la Auditoría Contable", async ({ page }, testInfo) => {
    reproduce("BUG-GER-004", "los egresos (crear/aprobar) no generan registros de auditoría")
    const expense = await test.step("Precondición: Admisión registra un egreso y Caja lo aprueba", () => approvedExpense(12))

    await test.step("1. Gerente abre 'Auditoría Contable'", async () => {
      await page.goto("/audit-logs")
      await expect(page.getByRole("heading", { name: "Auditoría Contable" })).toBeVisible()
      await page.waitForLoadState("networkidle")
      await evidence(page, testInfo, "BUG-GER-004 auditoria contable")
    })
    await test.step("Esperado: el historial del egreso tiene al menos la creación y la aprobación", async () => {
      const api = await apiAs("admin")
      const response = await api.get(`/api/v1/accounting-audit/entity/AccountingExpense/${expense.id}`)
      const body = await response.json()
      const logs = body.data ?? body
      expect(
        Array.isArray(logs) ? logs.length : 0,
        defecto("BUG-GER-004", `el egreso ${expense.id} tiene ${Array.isArray(logs) ? logs.length : 0} registros de auditoría`)
      ).toBeGreaterThanOrEqual(2)
    })
  })
})
