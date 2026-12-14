import { test, expect } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"

/** Catálogo de Pruebas — HU-0011 · Módulo D (E2E): RR. HH. consulta comisiones sin poder modificarlas. */
test.use({ storageState: storageStateFor("hr") })

test("TCN-PE-CRE-GER-023 — RR. HH. ve el reporte de comisiones sin editar tasas ni pagar (CA7)", async ({ page }, testInfo) => {
  await hideDevtools(page)
  await page.goto("/commissions")
  await expect(page.getByRole("heading", { name: "Comisiones por psicólogo" })).toBeVisible()
  await page.waitForLoadState("networkidle")
  await evidence(page, testInfo, "HU-0011 comisiones RRHH")
  await expect(page.getByRole("button", { name: /editar tasa/i })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /pagar|marcar como pagad/i })).toHaveCount(0)
  await expect(page.getByRole("columnheader", { name: "Acciones" })).toHaveCount(0)
})
