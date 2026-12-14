import { test, expect, request } from "@playwright/test"
import { BACK_URL } from "../../../paths"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { limpiarUsuariosQA,
  ClienteGoogle,
  GOOGLE_PATHS,
  expectGoogleBackend,
  filaUsuario,
  nuevoSub,
  payloadJwt,
  rutasCon,
  usuarioQA,
} from "../../support/googleIdentity"

test.afterAll(limpiarUsuariosQA)

/**
 * Catálogo de Pruebas — HU-0025 · Módulo E: la sesión creada con Google es la misma que la del
 * login con contraseña y asigna el rol correspondiente (CA3); datos sensibles y límite de intentos.
 */
type Rol = { role: { id: string; name: string } }

let cliente: ClienteGoogle
test.beforeAll(expectGoogleBackend)
test.beforeEach(async () => {
  cliente = await ClienteGoogle.abrir()
})
test.afterEach(() => cliente.close())

async function loginConContrasena(email: string) {
  const ctx = await request.newContext({ baseURL: BACK_URL })
  const response = await ctx.post("/auth/login", { data: { email, password: "sensespass" } })
  return { ctx, response }
}

test.describe("HU-0025 — Sesión y rol (E)", () => {
  test("TCN-PE-SSO-USR-037 — la sesión con Google equivale a la del login con contraseña (CA3)", async () => {
    const usuario = await usuarioQA({ roles: ["ADMISSION", "PSYCHOLOGIST"] })
    const google = await cliente.ingresarComo(usuario.email)
    expect(google.status()).toBe(200)
    const conGoogle = await google.json()

    const { ctx, response } = await loginConContrasena(usuario.email)
    try {
      expect(response.status()).toBe(200)
      const conClave = await response.json()
      expect(Object.keys(conGoogle).sort(), "mismas claves en la respuesta").toEqual(Object.keys(conClave).sort())
      expect(Object.keys(conGoogle.user).sort(), "mismos datos del usuario").toEqual(
        Object.keys(conClave.user).filter((k) => k !== "googleSub" && k !== "password").sort()
      )
      const roles = (u: { roles: Rol[] }) => u.roles.map((r) => r.role.name).sort()
      expect(roles(conGoogle.user)).toEqual(["ADMISSION", "PSYCHOLOGIST"])
      expect(roles(conGoogle.user)).toEqual(roles(conClave.user))
      expect(payloadJwt(conGoogle.token), "el token aún no tiene rol: se elige después").not.toHaveProperty("roleId")
    } finally {
      await ctx.dispose()
    }
  })

  test("TCN-PE-SSO-USR-038 — tras Google se elige el rol y se accede con los permisos de ese rol (CA3)", async () => {
    const usuario = await usuarioQA({ roles: ["ADMISSION"] })
    const login = await (await cliente.ingresarComo(usuario.email)).json()
    const admission = (login.user.roles as Rol[]).find((r) => r.role.name === "ADMISSION")!.role.id

    const [{ id: adminRoleId }] = await sql<{ id: string }>(`SELECT id FROM "Role" WHERE name = 'ADMIN'`)
    const ajeno = await cliente.elegirRol(adminRoleId)
    expect(ajeno.status(), "no puede elegir un rol que no tiene").toBeGreaterThanOrEqual(400)

    const elegido = await cliente.elegirRol(admission)
    expect(elegido.status()).toBe(200)
    const { accessToken, roleSelected } = await elegido.json()
    expect(roleSelected).toBe("ADMISSION")

    const api = await request.newContext({ baseURL: BACK_URL, extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } })
    try {
      expect((await api.get("/api/v1/suggestions/catalogs")).status(), "permiso de Admisión").toBe(200)
      expect((await api.get("/api/v1/users")).status(), "sin permiso de Gerencia").toBe(403)
    } finally {
      await api.dispose()
    }
  })

  test("TCN-PE-SSO-USR-039 — la sesión de Google se renueva con la cookie y se cierra con logout", async () => {
    const usuario = await usuarioQA()
    expect((await cliente.ingresarComo(usuario.email)).status()).toBe(200)
    const refresh = await cliente.ctx.post("/auth/refresh-token")
    expect(refresh.status()).toBe(200)
    expect((await refresh.json()).accessToken).toEqual(expect.any(String))

    expect((await cliente.ctx.post("/auth/logout")).status()).toBe(204)
    expect((await cliente.ctx.post("/auth/refresh-token")).status(), "sin cookie tras logout").toBe(401)
  })

  test("TCN-PE-SSO-USR-040 — el usuario vinculado sigue entrando con su contraseña", async () => {
    const sub = nuevoSub()
    const usuario = await usuarioQA()
    expect((await cliente.ingresarComo(usuario.email, { sub })).status()).toBe(200)
    const { ctx, response } = await loginConContrasena(usuario.email)
    await ctx.dispose()
    expect(response.status()).toBe(200)
    expect((await filaUsuario(usuario.id)).googleSub, "la vinculación se mantiene").toBe(sub)
  })

  test("TCN-PE-SSO-USR-041 — ninguna respuesta expone la contraseña ni la cuenta Google vinculada", async () => {
    const usuario = await usuarioQA({ roles: ["ADMISSION"] })
    const google = await (await cliente.ingresarComo(usuario.email)).json()
    const roleId = (google.user.roles as Rol[])[0].role.id
    const respuestas: Record<string, unknown> = { "POST /auth/google": google }
    respuestas["POST /auth/refresh-token"] = await (await cliente.ctx.post("/auth/refresh-token")).json()
    respuestas["POST /auth/select-role-location"] = await (await cliente.elegirRol(roleId)).json()

    const { ctx, response } = await loginConContrasena(usuario.email)
    respuestas["POST /auth/login"] = await response.json()
    await ctx.dispose()

    const admin = await apiAs("admin")
    respuestas["GET /api/v1/users/:id"] = await (await admin.get(`/api/v1/users/${usuario.id}`)).json()
    respuestas["GET /api/v1/users?search"] = await (await admin.get("/api/v1/users", { params: { search: usuario.lastName } })).json()
    respuestas["GET /api/v1/users/search"] = await (await admin.get("/api/v1/users/search", { params: { searchQuery: usuario.lastName } })).json()

    const fugas = Object.entries(respuestas).flatMap(([endpoint, body]) =>
      rutasCon(body, ["password", "googleSub"]).map((ruta) => `${endpoint} → ${ruta}`)
    )
    expect(fugas, `campos sensibles en las respuestas: ${fugas.join("; ")}`).toEqual([])
  })

  test("TCN-PE-SSO-USR-042 — límite de intentos: 60 cada 15 min, compartido entre desafío e ingreso", async () => {
    for (let i = 0; i < 30; i++) expect((await cliente.desafio()).status, `desafío ${i + 1}`).toBe(200)
    for (let i = 0; i < 30; i++) expect((await cliente.ingresar(undefined, { data: {} })).status(), `ingreso ${i + 31}`).toBe(400)

    const bloqueado = await cliente.ctx.post(GOOGLE_PATHS.login, { data: { credential: "x" } })
    expect(bloqueado.status(), "intento 61").toBe(429)
    const headers = bloqueado.headers()
    expect(Number(headers["retry-after"]), "Retry-After en segundos").toBeGreaterThan(0)
    expect(headers["ratelimit-policy"]).toMatch(/60;w=900/)
    expect((await cliente.desafio()).status, "el desafío también queda bloqueado").toBe(429)

    const otroEquipo = await ClienteGoogle.abrir()
    try {
      expect((await otroEquipo.desafio()).status, "otro cliente no se ve afectado").toBe(200)
    } finally {
      await otroEquipo.close()
    }
  })
})
