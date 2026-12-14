import { test, expect, request } from "@playwright/test"
import { BACK_URL } from "../../../paths"
import { crearUsuario, limpiarLogin } from "../../support/login"

/**
 * Catálogo de Pruebas — HU-0028 (Rediseño del login y visibilidad de contraseña)
 * Módulos B y C (API): límite de intentos, validación y usuario inactivo. Backend real.
 */
test.afterAll(limpiarLogin)

const login = async (email: string, password: string) => {
  const ctx = await request.newContext({ baseURL: BACK_URL })
  const r = await ctx.post("/auth/login", { data: { email, password } })
  const out = { status: r.status(), text: await r.text() }
  await ctx.dispose()
  return out
}

test.describe("HU-0028 — Inicio de sesión por API (B, C)", () => {
  test("TCN-PE-LOG-USR-012 — tras muchos intentos fallidos el backend responde 429 (CA3)", async () => {
    const u = await crearUsuario({ roles: ["ADMISSION"] })
    const estados: number[] = []
    for (let i = 0; i < 20; i++) estados.push((await login(u.email, `incorrecta-${i}`)).status)
    expect(estados, `estados: ${estados.join(",")}; el login con contraseña no tiene limitador (solo /auth/google lo tiene)`).toContain(429)
  })

  test("TCN-PE-LOG-USR-015 — una contraseña de 5 caracteres se rechaza con 400 (CA1)", async () => {
    const r = await login("admin@gmail.com", "12345")
    expect(r.status, r.text).toBe(400)
  })

  test("TCN-PE-LOG-USR-016 — un usuario inactivo no entra y el mensaje no revela si el correo existe (CA1)", async () => {
    const u = await crearUsuario({ activo: false, roles: ["ADMISSION"] })
    const inactivo = await login(u.email, u.password)
    const inexistente = await login("nadie-qa-e2e@senses.test", "sensespass")
    expect([401, 403], inactivo.text).toContain(inactivo.status)
    expect(inactivo.status, "mismo código que un correo inexistente").toBe(inexistente.status)
  })
})
