import { test, expect } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"

// Humo: páginas públicas (sin sesión).
test.describe("Páginas públicas", () => {
  test("login muestra el formulario", async ({ page }, testInfo) => {
    await page.goto("/auth")
    await expect(page.getByRole("heading", { name: "Iniciar Sesión" })).toBeVisible()
    await expect(page.locator("#email")).toBeVisible()
    await expect(page.locator("#password")).toBeVisible()
    await evidence(page, testInfo, "login")
  })

  test("credenciales inválidas no permiten ingresar", async ({ page }, testInfo) => {
    await page.goto("/auth")
    await page.locator("#email").fill("admin@gmail.com")
    await page.locator("#password").fill("clave-incorrecta")
    await page.getByRole("button", { name: "Ingresar" }).click()
    await page.waitForTimeout(1500)
    await expect(page).toHaveURL(/\/auth$/)
    await evidence(page, testInfo, "login-credenciales-invalidas")
  })

  test("restablecer contraseña", async ({ page }, testInfo) => {
    await page.goto("/auth")
    // Desde HU-0028 (Front 07059b9) es un enlace: "¿Olvidaste tu contraseña?"
    await page.getByRole("link", { name: /Olvidaste tu contraseña/ }).click()
    await expect(page).toHaveURL(/request-password-reset/)
    await evidence(page, testInfo, "restablecer-contrasena")
  })

  test("ruta protegida sin sesión redirige al login", async ({ page }, testInfo) => {
    await page.goto("/patients")
    await expect(page).toHaveURL(/\/auth/)
    await evidence(page, testInfo, "ruta-protegida-sin-sesion")
  })
})
