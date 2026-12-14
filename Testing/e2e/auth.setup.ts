import { test as setup, expect } from "@playwright/test"
import { USERS, UI_ROLES, storageStateFor } from "./fixtures/users"
import { BACK_URL } from "../paths"

// Inicia sesión una vez por rol (login + selección de rol) y guarda la sesión,
// para que los specs arranquen ya autenticados con test.use({ storageState }).
//
// SEGURIDAD: verifica que el login vaya al backend LOCAL. Si el frontend apuntara a otro
// backend (p. ej. producción por falta de VITE_API_URL), la corrida se detiene aquí.
for (const role of UI_ROLES) {
  setup(`login como ${role}`, async ({ page }) => {
    const user = USERS[role]

    await page.goto("/auth")
    await page.locator("#email").fill(user.email)
    await page.locator("#password").fill(user.password)
    const [loginRequest] = await Promise.all([
      page.waitForRequest((r) => r.url().includes("/auth/login") && r.method() === "POST"),
      page.getByRole("button", { name: "Ingresar" }).click(),
    ])
    expect(
      loginRequest.url().startsWith(BACK_URL),
      `El frontend envía el login a ${new URL(loginRequest.url()).origin}, no al backend local ${BACK_URL}. Se detiene para no tocar otro entorno.`
    ).toBe(true)

    await expect(page).toHaveURL(/\/auth\/select/)
    await page.getByRole("combobox").click()
    await page.getByRole("option", { name: user.roleLabel!, exact: true }).click()
    await page.getByRole("button", { name: "Ingresar" }).click()

    await expect(page).not.toHaveURL(/\/auth/)
    await page.context().storageState({ path: storageStateFor(role) })
  })
}
