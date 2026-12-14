import { test, expect } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { UI_ROLES, storageStateFor } from "../../fixtures/users"

// Recorrido de regresión: por cada rol de la interfaz abre CADA opción del menú lateral,
// verifica que la pantalla cargue sin 404 / acceso denegado / errores 5xx del
// API, y guarda una captura en reports/screenshots/tour/<rol>-<opcion>.png.
//
// Las opciones se descubren del propio menú, así el recorrido se adapta solo
// cuando una rama nueva agrega o quita pantallas.
for (const role of UI_ROLES) {
  test.describe(`Menú de ${role}`, () => {
    test.use({ storageState: storageStateFor(role) })

    test(`todas las opciones del menú cargan (${role})`, async ({ page }, testInfo) => {
      const serverErrors: string[] = []
      page.on("response", (res) => {
        if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`)
      })

      await page.goto("/")
      const menu = page.locator('[data-sidebar="menu-button"]')
      await expect(menu.first()).toBeVisible()
      await evidence(page, testInfo, `${role}-inicio`)

      const items = (await menu.allInnerTexts())
        .map((t) => t.trim())
        .filter((t) => t && t !== "Cerrar sesión")
      testInfo.annotations.push({ type: "menú", description: items.join(" | ") })

      for (const item of items) {
        await test.step(item, async () => {
          const errorsBefore = serverErrors.length
          await menu.filter({ hasText: item }).first().click()
          await page.waitForLoadState("networkidle")

          await expect.soft(page.getByText(/^Cargando/i), `${item}: se queda cargando`).toHaveCount(0, { timeout: 15_000 })
          await expect.soft(page.getByText("Página no encontrada"), `${item}: 404`).toHaveCount(0)
          await expect.soft(page.getByText("No tienes permisos para ver esta página"), `${item}: acceso denegado`).toHaveCount(0)
          expect.soft(serverErrors.slice(errorsBefore), `${item}: errores 5xx del API`).toEqual([])

          await evidence(page, testInfo, `${role}-${item}`)
        })
      }
    })
  })
}
