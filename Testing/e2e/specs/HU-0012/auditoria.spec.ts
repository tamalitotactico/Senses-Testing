import { test, expect } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { cobro, limpiarFinanzas } from "../../support/finanzas"
import { sql } from "../../support/db"

/** Catálogo de Pruebas — HU-0012 · pantalla de auditoría de Gerencia (/audit-logs). */
test.use({ storageState: storageStateFor("admin") })
test.afterAll(limpiarFinanzas)

const limaHora = (d: Date) =>
  new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
    .format(d)
    .replace(",", "")

test("TCN-PE-AUD-GER-010 — la fecha y hora se muestran en hora de Lima (CA5)", async ({ page }, testInfo) => {
  const ingreso = await cobro(55)
  const [log] = await sql<{ createdAt: Date }>(`SELECT "createdAt" FROM "AccountingAuditLog" WHERE "entityId" = $1`, [ingreso.id])
  await hideDevtools(page)
  await page.goto("/audit-logs")
  await expect(page.getByRole("heading", { name: "Auditoría Contable" })).toBeVisible()
  const primera = page.locator("tbody tr").first()
  await expect(primera).toContainText("AccountingIncome")
  await evidence(page, testInfo, "HU-0012 auditoria hora")
  // pg devuelve el timestamp sin zona como hora local del proceso: se reinterpreta como UTC.
  const utc = new Date(Date.UTC(log.createdAt.getFullYear(), log.createdAt.getMonth(), log.createdAt.getDate(), log.createdAt.getHours(), log.createdAt.getMinutes(), log.createdAt.getSeconds()))
  await expect(primera.locator("td").first()).toHaveText(limaHora(utc))
})

test("TCN-PE-AUD-GER-023 — Gerencia ve usuario, acción, entidad y fecha, y puede filtrar por fecha (CA7)", async ({ page }, testInfo) => {
  await hideDevtools(page)
  await page.goto("/audit-logs")
  for (const columna of ["Fecha y Hora", "Usuario Responsable", "Entidad", "Acción"]) {
    await expect(page.getByRole("columnheader", { name: columna })).toBeVisible()
  }
  await evidence(page, testInfo, "HU-0012 auditoria")
  await expect(page.locator('input[type="date"], input[type="datetime-local"]'), "la pantalla no tiene filtro por fecha").not.toHaveCount(0)
})
