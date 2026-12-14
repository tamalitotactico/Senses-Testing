import { test, expect } from "@playwright/test"
import { evidence } from "../../fixtures/evidence"
import { USERS } from "../../fixtures/users"
import { FRONT_GOOGLE_URL } from "../../support/googleConfig"
import { crearUsuario, limpiarLogin } from "../../support/login"

/**
 * Catálogo de Pruebas — HU-0028 (Rediseño del login y visibilidad de contraseña)
 * Módulos B, C y D (navegador): mensajes, inicio de sesión, Google y diseño adaptable.
 * Frontend real (Front c573f7c) contra backend real, sin sesión previa.
 */
test.use({ storageState: { cookies: [], origins: [] } })
test.afterAll(limpiarLogin)

const ingresar = async (page: import("@playwright/test").Page, email: string, password: string) => {
  await page.goto("/auth")
  await page.locator("#email").fill(email)
  await page.locator("#password").fill(password)
  await page.getByRole("button", { name: "Ingresar" }).click()
}

test.describe("HU-0028 — Inicio de sesión en el navegador (B, C)", () => {
  test("TCN-PE-LOG-USR-013 — un 429 del backend muestra «Has realizado demasiados intentos…» (CA3)", async ({ page }, testInfo) => {
    await page.route(/\/auth\/login$/, (route) => route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ message: "Too many requests" }) }))
    await ingresar(page, "admin@gmail.com", "sensespass")
    await expect(page.getByRole("alert")).toHaveText(/Has realizado demasiados intentos/)
    await evidence(page, testInfo, "login-429")
  })

  test("TCN-PE-LOG-USR-014 — con credenciales válidas llega a la selección de rol (CA1)", async ({ page }, testInfo) => {
    await ingresar(page, USERS.admin.email, USERS.admin.password)
    await expect(page).toHaveURL(/\/auth\/select/)
    await evidence(page, testInfo, "login-correcto")
  })

  test("TCN-PE-LOG-USR-017 — las páginas de restablecer y activar cuenta cargan (CA1)", async ({ page }, testInfo) => {
    await page.goto("/auth")
    await page.getByRole("link", { name: /Olvidaste tu contraseña/ }).click()
    await expect(page).toHaveURL(/\/auth\/request-password-reset/)
    await expect(page.locator("form, h1, h2").first()).toBeVisible()
    await evidence(page, testInfo, "restablecer")
    await page.goto("/auth/activate-account?token=qa-token-invalido")
    await expect(page.locator("body")).not.toHaveText(/^\s*$/)
    await expect(page.locator("h1, h2, p").first()).toBeVisible()
    await evidence(page, testInfo, "activar")
  })

  test("TCN-PE-LOG-USR-018 — un usuario con dos roles ve ambos en la selección (CA1)", async ({ page }) => {
    const u = await crearUsuario({ roles: ["ADMISSION", "PSYCHOLOGIST"] })
    await ingresar(page, u.email, u.password)
    await expect(page).toHaveURL(/\/auth\/select/)
    await page.getByRole("combobox").click()
    await expect(page.getByRole("option", { name: "Admisión", exact: true })).toBeVisible()
    await expect(page.getByRole("option", { name: "Psicólogo", exact: true })).toBeVisible()
  })
})

test.describe("HU-0028 — Google (C)", () => {
  test.use({ baseURL: FRONT_GOOGLE_URL })

  test("TCN-PE-LOG-USR-019 — el botón «Continuar con Google» sigue disponible (CA4)", async ({ page }, testInfo) => {
    await page.route("https://accounts.google.com/gsi/client", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.google={accounts:{id:{initialize(){},renderButton(p){const b=document.createElement("button");b.type="button";b.textContent="Continuar con Google";p.appendChild(b)}}}}`,
      })
    )
    await page.goto("/auth")
    await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeVisible()
    await evidence(page, testInfo, "login-google")
  })
})

test.describe("HU-0028 — Diseño adaptable (D)", () => {
  test("TCN-PE-LOG-USR-020 — a 375 px no hay scroll horizontal y los controles se ven (CA5)", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto("/auth")
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(sobra, "píxeles de scroll horizontal").toBeLessThanOrEqual(0)
    await expect(page.locator(".senses-login-art")).toBeHidden()
    for (const sel of ["#email", "#password"]) await expect(page.locator(sel)).toBeInViewport()
    await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible()
    await evidence(page, testInfo, "login-375")
  })

  test("TCN-PE-LOG-USR-021 — a 1440 px se ve el arte lateral y el formulario (CA5)", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/auth")
    await expect(page.locator(".senses-login-art")).toBeVisible()
    await expect(page.locator("#email")).toBeVisible()
    await evidence(page, testInfo, "login-1440")
  })

  test("TCN-PE-LOG-USR-022 — las fuentes del login cargan desde el propio sitio (CA5)", async ({ page }) => {
    const externas: string[] = []
    const locales: string[] = []
    page.on("request", (r) => {
      if (r.resourceType() !== "font") return
      ;(new URL(r.url()).origin === new URL(page.url() || "http://localhost:5173").origin ? locales : externas).push(r.url())
    })
    await page.goto("/auth")
    await page.evaluate(() => document.fonts.ready)
    expect(externas, "fuentes desde otros dominios").toEqual([])
    expect(locales.some((u) => /senses-login-(inter|poppins)/.test(u)), `fuentes pedidas: ${locales.join(", ") || "ninguna"}`).toBe(true)
  })
})
