import crypto, { randomUUID } from "node:crypto"
import { request, type APIRequestContext, type APIResponse } from "@playwright/test"
import { BACK_URL, FRONT_URL } from "../../paths"
import { readBackendEnv, sql } from "./db"
import { purgar } from "./limpieza"
import { GOOGLE_QA_CLIENT_ID, GOOGLE_QA_WORKSPACE_DOMAIN } from "./googleConfig"
import type { RoleName } from "../fixtures/users"

/**
 * HU-0025 — "Continuar con Google" contra el backend REAL.
 *
 * Google se simula SOLO en la emisión del ID token: el preload del backend de pruebas
 * (backend-preload.cjs) publica una llave RSA de QA como certificado de Google y firma tokens
 * con ella. La verificación (firma, emisor, audiencia, vigencia) la hace la librería real
 * "google-auth-library", y el resto de reglas, el código de Senses.
 */
export { GOOGLE_QA_CLIENT_ID, GOOGLE_QA_WORKSPACE_DOMAIN }

export const GOOGLE_PATHS = { nonce: "/auth/google/nonce", login: "/auth/google" } as const
const TEST_PREFIX = "/__test__/google-identity"

export const MENSAJES = {
  origen: "Origen no permitido para iniciar sesión con Google",
  json: "Se requiere Content-Type application/json",
  reiniciar: "Reinicia el inicio de sesión con Google",
  credencial: "Credencial de Google inválida o vencida",
  verificada: "Se requiere una cuenta Google verificada y un inicio de sesión válido",
  dominio: "Se requiere Gmail o una cuenta institucional de Google con dominio .edu.pe autorizado",
  sinUsuario: "Esta cuenta Google no tiene un usuario habilitado en Senses",
  inactiva: "La cuenta no está activa o verificada",
  vinculadoOtra: "El usuario ya está vinculado a otra cuenta de Google",
} as const

// --- Backend de pruebas -------------------------------------------------------------

async function testRoute<T>(method: "get" | "post", path: string, data?: unknown): Promise<{ status: number; body: T }> {
  const ctx = await request.newContext({ baseURL: BACK_URL })
  try {
    const response = await ctx[method](`${TEST_PREFIX}${path}`, data === undefined ? undefined : { data })
    const text = await response.text()
    let body: unknown = text
    try {
      body = JSON.parse(text)
    } catch {
      /* texto */
    }
    return { status: response.status(), body: body as T }
  } finally {
    await ctx.dispose()
  }
}

/** Falla con un mensaje claro si el backend en ejecución no tiene el Google simulado configurado. */
export async function expectGoogleBackend() {
  const { status, body } = await testRoute<{ clientId: string | null }>("get", "/health")
  if (status !== 200 || body.clientId !== GOOGLE_QA_CLIENT_ID) {
    throw new Error(
      `El backend en ${BACK_URL} no es el backend de pruebas de HU-0025 (Google simulado con client ID ${GOOGLE_QA_CLIENT_ID}). ` +
        "Detén el backend que levantaste a mano y vuelve a ejecutar: Playwright lo levanta con la configuración correcta."
    )
  }
}

/** Veces que el backend pidió los certificados de Google (= intentó verificar un ID token). */
export const certFetches = async () => (await testRoute<{ certFetches: number }>("get", "/state")).body.certFetches

// --- ID tokens ----------------------------------------------------------------------

export type Claims = Record<string, unknown>

/** Identificador inmutable de una cuenta Google (sub): 21 dígitos. */
export const nuevoSub = () => "1" + Array.from({ length: 20 }, () => crypto.randomInt(10)).join("")

const now = () => Math.floor(Date.now() / 1000)

/** Claims de un ID token válido de Google para `email` y el `nonce` del desafío. */
export function claims(email: string, nonce: string | undefined, overrides: Claims = {}): Claims {
  const domain = email.split("@")[1]?.toLowerCase()
  const base: Claims = {
    iss: "https://accounts.google.com",
    azp: GOOGLE_QA_CLIENT_ID,
    aud: GOOGLE_QA_CLIENT_ID,
    sub: nuevoSub(),
    email,
    email_verified: true,
    name: "Cuenta QA",
    iat: now(),
    exp: now() + 3600,
    ...(nonce === undefined ? {} : { nonce }),
    ...(domain && domain !== "gmail.com" ? { hd: domain } : {}),
  }
  const merged: Claims = { ...base, ...overrides }
  for (const [key, value] of Object.entries(merged)) if (value === undefined) delete merged[key]
  return merged
}

/** ID token firmado con la llave "de Google" que acepta el backend de pruebas. */
export async function firmar(payload: Claims, header: Record<string, unknown> = {}): Promise<string> {
  const { status, body } = await testRoute<{ credential: string }>("post", "/token", { claims: payload, header })
  if (status !== 200) throw new Error(`No se pudo firmar el token de prueba (${status})`)
  return body.credential
}

const b64url = (value: unknown) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url")
let foreignKey: crypto.KeyObject | undefined

/** Token con el MISMO kid pero firmado con otra llave (falsificado). */
export function firmarConOtraLlave(payload: Claims, kid = "senses-qa-google-key"): string {
  foreignKey ??= crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey
  const input = `${b64url({ alg: "RS256", kid, typ: "JWT" })}.${b64url(payload)}`
  return `${input}.${crypto.sign("RSA-SHA256", Buffer.from(input), foreignKey).toString("base64url")}`
}

/** Token sin firma (alg "none"). */
export const tokenSinFirma = (payload: Claims) =>
  `${b64url({ alg: "none", kid: "senses-qa-google-key", typ: "JWT" })}.${b64url(payload)}.`

/** Firma HS256 con el secreto real del backend: permite fabricar desafíos vencidos o con otro propósito. */
export function cookieDesafio(payload: Claims, secret?: string): string {
  const key = secret ?? process.env.JWT_SECRET_KEY ?? readBackendEnv().JWT_SECRET_KEY
  const input = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(payload)}`
  return `${input}.${crypto.createHmac("sha256", key).update(input).digest("base64url")}`
}

/** Payload de un JWT (sin verificar), para inspeccionar el desafío o el token de sesión. */
export const payloadJwt = (token: string) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))

// --- Cliente "navegador" --------------------------------------------------------------

export interface Desafio {
  response: APIResponse
  status: number
  nonce: string
}

/**
 * Cliente HTTP que se comporta como el frontend: envía Origin, guarda cookies (desafío y
 * refresh) y usa su PROPIA ventana del límite de intentos (encabezado x-qa-rate-key).
 */
export class ClienteGoogle {
  private constructor(
    public ctx: APIRequestContext,
    readonly rateKey: string,
    private readonly origin: string | null
  ) {}

  private static context(rateKey: string, origin: string | null, storageState?: Awaited<ReturnType<APIRequestContext["storageState"]>>) {
    return request.newContext({
      baseURL: BACK_URL,
      extraHTTPHeaders: { "x-qa-rate-key": rateKey, ...(origin ? { Origin: origin } : {}) },
      storageState,
    })
  }

  static async abrir(options: { origin?: string | null; rateKey?: string } = {}) {
    const rateKey = options.rateKey ?? `hu25-${randomUUID()}`
    const origin = options.origin === undefined ? FRONT_URL : options.origin
    return new ClienteGoogle(await ClienteGoogle.context(rateKey, origin), rateKey, origin)
  }

  async desafio(options: { headers?: Record<string, string>; data?: unknown } = {}): Promise<Desafio> {
    const response = await this.ctx.post(GOOGLE_PATHS.nonce, { data: options.data ?? {}, headers: options.headers })
    const body = await response.json().catch(() => ({}))
    return { response, status: response.status(), nonce: body.nonce }
  }

  ingresar(credential: unknown, options: { headers?: Record<string, string>; data?: unknown } = {}) {
    return this.ctx.post(GOOGLE_PATHS.login, { data: options.data ?? { credential }, headers: options.headers })
  }

  /** Desafío + ID token de Google para `email` + ingreso. `overrides` cambia claims del token. */
  async ingresarComo(email: string, overrides: Claims = {}) {
    const { nonce } = await this.desafio()
    return this.ingresar(await firmar(claims(email, nonce, overrides)))
  }

  async cookie(name: string) {
    return (await this.ctx.storageState()).cookies.find((c) => c.name === name)
  }

  /** Reemplaza (o quita, con null) la cookie del desafío, p. ej. por una vencida o alterada. */
  async ponerCookieDesafio(value: string | null) {
    const state = await this.ctx.storageState()
    const cookies = state.cookies.filter((c) => c.name !== "googleLoginNonce")
    if (value !== null) {
      cookies.push({
        name: "googleLoginNonce", value, domain: "localhost", path: "/auth/google",
        expires: -1, httpOnly: true, secure: false, sameSite: "Lax",
      })
    }
    const ctx = await ClienteGoogle.context(this.rateKey, this.origin, { origins: [], cookies })
    await this.ctx.dispose()
    this.ctx = ctx
  }

  /** Elige un rol con la cookie de refresh de la sesión (igual que la pantalla "Seleccione su rol"). */
  elegirRol(roleId: string) {
    return this.ctx.post("/auth/select-role-location", { data: { roleId } })
  }

  close() {
    return this.ctx.dispose()
  }
}

/** Cabeceras Set-Cookie de una respuesta. */
export const setCookies = (response: APIResponse) =>
  response
    .headersArray()
    .filter((h) => h.name.toLowerCase() === "set-cookie")
    .map((h) => h.value)

// --- Usuarios de Senses --------------------------------------------------------------

export interface UsuarioQA {
  id: string
  email: string
  dni: string
  firstName: string
  lastName: string
}

const tag = () => randomUUID().slice(0, 8)

/** Correo único de QA en el dominio indicado (gmail.com por defecto). */
export const correoQA = (domain = "gmail.com") => `qa.hu25.${tag()}@${domain}`
export const correoInstitucional = () => correoQA(GOOGLE_QA_WORKSPACE_DOMAIN)

/**
 * Crea un usuario directamente en la base (el alta por API envía un correo de activación).
 * Su contraseña es la de los usuarios sembrados ("sensespass").
 */
export async function usuarioQA(
  options: { email?: string; roles?: RoleName[]; active?: boolean; verified?: boolean; googleSub?: string | null } = {}
): Promise<UsuarioQA> {
  const id = randomUUID()
  const email = options.email ?? correoQA()
  let dni = ""
  for (let attempt = 0; attempt < 50 && !dni; attempt++) {
    const candidate = "6" + String(crypto.randomInt(0, 10_000_000)).padStart(7, "0")
    const [taken] = await sql(`SELECT 1 FROM "User" WHERE dni = $1`, [candidate])
    if (!taken) dni = candidate
  }
  const firstName = "Google"
  const lastName = `QA-${tag()}`
  await sql(
    `INSERT INTO "User" (id, "firstName", "lastName", dni, email, password, "googleSub", "isActive", "isEmailVerified", "createdAt", "updatedAt")
     SELECT $1, $2, $3, $4, $5, password, $6, $7, $8, now(), now() FROM "User" WHERE email = 'admin@gmail.com'`,
    [id, firstName, lastName, dni, email, options.googleSub ?? null, options.active ?? true, options.verified ?? true]
  )
  for (const role of options.roles ?? ["ADMISSION"]) {
    await sql(`INSERT INTO "UserRole" ("userId", "roleId") SELECT $1, id FROM "Role" WHERE name = $2 LIMIT 1`, [id, role])
  }
  return { id, email, dni, firstName, lastName }
}

export async function filaUsuario(id: string) {
  const [row] = await sql<{ email: string; googleSub: string | null; isActive: boolean; isEmailVerified: boolean }>(
    `SELECT email, "googleSub", "isActive", "isEmailVerified" FROM "User" WHERE id = $1`,
    [id]
  )
  return row
}

export async function actualizarUsuario(id: string, changes: { isActive?: boolean; email?: string; googleSub?: string | null }) {
  const sets: string[] = []
  const values: unknown[] = [id]
  for (const [column, value] of Object.entries(changes)) {
    values.push(value)
    sets.push(`"${column}" = $${values.length}`)
  }
  await sql(`UPDATE "User" SET ${sets.join(", ")}, "updatedAt" = now() WHERE id = $1`, values)
}

/** Busca campos sensibles en cualquier nivel de un JSON (devuelve las rutas donde aparecen). */
export function rutasCon(value: unknown, keys: string[], path = "$"): string[] {
  if (Array.isArray(value)) return value.flatMap((item, i) => rutasCon(item, keys, `${path}[${i}]`))
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) => [
      ...(keys.includes(key) ? [`${path}.${key}`] : []),
      ...rutasCon(child, keys, `${path}.${key}`),
    ])
  }
  return []
}

/** Borra los usuarios QA de HU-0025 (correo qa.hu25.*, sin distinguir mayúsculas) y sus datos dependientes. */
export async function limpiarUsuariosQA() {
  const ids = (await sql<{ id: string }>(`SELECT id FROM "User" WHERE email ILIKE 'qa.hu25.%'`)).map((r) => r.id)
  if (ids.length) await purgar("User", ids)
}
