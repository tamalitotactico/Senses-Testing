import { request, test, type APIRequestContext, type APIResponse } from "@playwright/test"
import { BACK_URL } from "../../paths"
import { USERS, type RoleKey } from "../fixtures/users"

// Cliente HTTP del backend autenticado por ROL, igual que la app:
//   POST /auth/login  ->  POST /auth/select-role-location { roleId }  ->  accessToken con el rol.
//
// Cada petición hecha durante una prueba se ADJUNTA como evidencia ("http": método, ruta, rol,
// cuerpo, estado y respuesta). scripts/evidencia.mjs la dibuja en la imagen de las pruebas fallidas.

const tokenCache = new Map<RoleKey, { token: string; at: number }>()
const TOKEN_TTL_MS = 8 * 60 * 1000
const MAX_BODY = 1500

export async function tokenFor(role: RoleKey): Promise<string> {
  const cached = tokenCache.get(role)
  if (cached && Date.now() - cached.at < TOKEN_TTL_MS) return cached.token

  const user = USERS[role]
  const ctx = await request.newContext({ baseURL: BACK_URL })
  try {
    const login = await ctx.post("/auth/login", { data: { email: user.email, password: user.password } })
    if (!login.ok()) throw new Error(`Login de ${role} falló: ${login.status()} ${await login.text()}`)
    const { user: logged } = await login.json()
    const roleId = logged.roles.find((r: { role: { name: string } }) => r.role.name === user.role)?.role.id
    if (!roleId) throw new Error(`El usuario ${user.email} no tiene el rol ${user.role}`)

    const select = await ctx.post("/auth/select-role-location", { data: { roleId } })
    if (!select.ok()) throw new Error(`Selección de rol ${role} falló: ${select.status()} ${await select.text()}`)
    const { accessToken } = await select.json()
    tokenCache.set(role, { token: accessToken, at: Date.now() })
    return accessToken
  } finally {
    await ctx.dispose()
  }
}

const describeBody = (options?: { data?: unknown; multipart?: Record<string, unknown> }) => {
  if (options?.multipart) {
    return Object.entries(options.multipart)
      .map(([field, value]) => {
        const file = value as { name?: string; mimeType?: string; buffer?: Buffer }
        return file?.buffer ? `${field}=${file.name} (${file.mimeType}, ${(file.buffer.length / 1024).toFixed(0)} KB)` : `${field}=${String(value)}`
      })
      .join(", ")
  }
  return options?.data === undefined ? undefined : JSON.stringify(options.data).slice(0, 300)
}

const truncate = (text: string) => {
  const clean = text.replace(/"stack":"(?:[^"\\]|\\.)*"/, '"stack":"…"') // el stack de desarrollo no aporta a la evidencia
  return clean.length > MAX_BODY ? `${clean.slice(0, MAX_BODY)}…` : clean
}

/** Adjunta el intercambio a la prueba en curso (si hay una). */
const record = async (role: RoleKey | null, method: string, path: string, options: unknown, response: APIResponse) => {
  let info
  try {
    info = test.info()
  } catch {
    return // fuera de una prueba (p. ej. utilidades de datos)
  }
  let responseBody = ""
  try {
    const type = response.headers()["content-type"] ?? ""
    responseBody = /json|text|html/.test(type) ? truncate(await response.text()) : `[${type || "binario"}, ${(await response.body()).length} bytes]`
  } catch {
    responseBody = "[sin cuerpo]"
  }
  await info.attach("http", {
    contentType: "application/json",
    body: JSON.stringify({ method, path, role, status: response.status(), requestBody: describeBody(options as never), responseBody }),
  })
}

/** Contexto HTTP del backend. `null` = sin sesión. Registra cada intercambio como evidencia. */
export async function apiAs(role: RoleKey | null): Promise<APIRequestContext> {
  const extraHTTPHeaders = role ? { Authorization: `Bearer ${await tokenFor(role)}` } : undefined
  const ctx = await request.newContext({ baseURL: BACK_URL, extraHTTPHeaders })
  for (const method of ["get", "post", "put", "patch", "delete"] as const) {
    const original = ctx[method].bind(ctx)
    ;(ctx as unknown as Record<string, unknown>)[method] = async (path: string, options?: unknown) => {
      const response = await original(path, options as never)
      await record(role, method.toUpperCase(), path, options, response)
      return response
    }
  }
  return ctx
}

/** Lee JSON sin romper si la respuesta no lo es (para mensajes de error legibles). */
export async function bodyOf(response: { text(): Promise<string> }) {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
