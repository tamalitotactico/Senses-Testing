import { test, expect, type Page } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { storageStateFor, type RoleKey } from "../../fixtures/users"
import { hideDevtools } from "../../support/hallazgos"
import { sql } from "../../support/db"

/**
 * Catálogo de Pruebas — HU-0022 · Módulo B: buscador de "Agendas individuales" en /schedules.
 * Se usa el psicólogo sembrado (psychologist@gmail.com).
 */
let psico: { id: string; lastName: string; dni: string; nombre: string }
test.beforeAll(async () => {
  ;[psico] = await sql<{ id: string; lastName: string; dni: string; nombre: string }>(`SELECT id, "lastName", dni, "firstName" || ' ' || "lastName" AS nombre FROM "User" WHERE email = 'psychologist@gmail.com'`)
})

async function abrirAgendas(page: Page) {
  await hideDevtools(page)
  await page.goto("/schedules")
  await page.getByRole("button", { name: "Agendas individuales" }).click()
  const campo = page.getByPlaceholder(/^Buscar/)
  await expect(campo).toBeVisible()
  return campo
}

for (const [rol, ids] of [
  ["admission", ["TCN-PE-BPS-ADM-016", "TCN-PE-BPS-ADM-017", "TCN-PE-BPS-ADM-018"]],
  ["admin", ["TCN-PE-BPS-ADM-019"]],
] as [RoleKey, string[]][]) {
  test.describe(`HU-0022 — Buscador en /schedules como ${rol} (B)`, () => {
    test.use({ storageState: storageStateFor(rol) })

    if (ids.includes("TCN-PE-BPS-ADM-016")) {
      test("TCN-PE-BPS-ADM-016 — buscar por apellido y abrir el horario del elegido (CA2, CA4)", async ({ page }, testInfo) => {
        const campo = await abrirAgendas(page)
        await campo.fill(psico.lastName)
        await evidence(page, testInfo, "HU-0022 busqueda por apellido")
        expect(await campo.inputValue(), "el buscador solo acepta números (DNI): no se puede escribir un apellido").toBe(psico.lastName)
        await page.getByRole("button", { name: "Buscar" }).click()
        await page.getByRole("row").filter({ hasText: psico.nombre }).getByRole("button").first().click()
        await expect(page).toHaveURL(new RegExp(`/schedules/psychologist/${psico.id}`))
      })

      test("TCN-PE-BPS-ADM-017 — buscar por DNI en pantalla muestra al psicólogo (CA3)", async ({ page }) => {
        const campo = await abrirAgendas(page)
        await campo.fill(psico.dni)
        await page.getByRole("button", { name: "Buscar" }).click()
        await expect(page.getByRole("row").filter({ hasText: psico.nombre })).toHaveCount(1)
      })

      test("TCN-PE-BPS-ADM-018 — los resultados se actualizan mientras se escribe, sin pulsar Buscar (CA1)", async ({ page }) => {
        const campo = await abrirAgendas(page)
        const filasAntes = await page.locator("tbody tr").count()
        await campo.pressSequentially(psico.dni, { delay: 80 })
        await page.waitForTimeout(1200)
        const filas = page.locator("tbody tr")
        expect(await filas.count(), "la tabla no cambia hasta pulsar 'Buscar'").toBeLessThanOrEqual(1)
        expect(filasAntes).toBeGreaterThan(0)
      })
    } else {
      test("TCN-PE-BPS-ADM-019 — Gerencia usa el buscador igual que Admisión", async ({ page }) => {
        const campo = await abrirAgendas(page)
        await campo.fill(psico.dni)
        await page.getByRole("button", { name: "Buscar" }).click()
        await expect(page.getByRole("row").filter({ hasText: psico.nombre })).toHaveCount(1)
      })
    }
  })
}
