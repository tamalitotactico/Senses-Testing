import { test, expect, type APIResponse } from "@playwright/test"
import { limpiarUsuariosQA,
  ClienteGoogle,
  GOOGLE_PATHS,
  MENSAJES,
  certFetches,
  claims,
  cookieDesafio,
  expectGoogleBackend,
  filaUsuario,
  firmar,
  firmarConOtraLlave,
  payloadJwt,
  setCookies,
  tokenSinFirma,
  usuarioQA,
} from "../../support/googleIdentity"

test.afterAll(limpiarUsuariosQA)

/**
 * Catálogo de Pruebas — HU-0025 (Autenticación rápida mediante Google OAuth)
 * Módulo B: desafío (nonce) · Módulo C: validación de la credencial de Google.
 *
 * Backend REAL; Google simulado solo en la emisión del ID token (ver support/googleIdentity.ts).
 */
const now = () => Math.floor(Date.now() / 1000)
const mensaje = async (r: APIResponse) => ((await r.json().catch(() => ({}))) as { message?: string }).message

let cliente: ClienteGoogle
test.beforeAll(expectGoogleBackend)
test.beforeEach(async () => {
  cliente = await ClienteGoogle.abrir()
})
test.afterEach(() => cliente.close())

test.describe("HU-0025 — Desafío de inicio de sesión (B)", () => {
  test("TCN-PE-SSO-USR-009 — emite un desafío de un solo uso en cookie segura y sin caché", async () => {
    const desafio = await cliente.desafio()
    expect(desafio.status).toBe(200)
    expect(desafio.nonce, "nonce de 32 bytes en hexadecimal").toMatch(/^[a-f0-9]{64}$/)
    expect(desafio.response.headers()["cache-control"]).toContain("no-store")

    const cookie = setCookies(desafio.response).find((c) => c.startsWith("googleLoginNonce="))
    expect(cookie, "Set-Cookie googleLoginNonce").toBeTruthy()
    expect(cookie).toMatch(/;\s*HttpOnly/i)
    expect(cookie).toMatch(/;\s*Path=\/auth\/google/i)
    expect(cookie).toMatch(/;\s*Max-Age=600/i)
    expect(cookie).toMatch(/;\s*SameSite=Lax/i)
  })

  test("TCN-PE-SSO-USR-010 — cada desafío es distinto y la cookie firma el mismo nonce por 10 minutos", async () => {
    const primero = await cliente.desafio()
    const cookie = await cliente.cookie("googleLoginNonce")
    const segundo = await cliente.desafio()
    expect(segundo.nonce).not.toBe(primero.nonce)

    const firmado = payloadJwt(cookie!.value)
    expect(firmado).toMatchObject({ purpose: "google-login", nonce: primero.nonce })
    expect(firmado.exp - firmado.iat).toBe(600)
    expect(cookie!.value, "la cookie no expone el nonce en claro como valor").not.toBe(primero.nonce)
  })

  test("TCN-PE-SSO-USR-011 — rechaza un Origin ausente o no permitido sin consultar a Google", async () => {
    const usuario = await usuarioQA()
    const token = await firmar(claims(usuario.email, "a".repeat(64)))
    const antes = await certFetches()

    for (const origin of [null, "https://evil.example", "http://localhost:5173.evil.example"]) {
      const otro = await ClienteGoogle.abrir({ origin })
      try {
        const nonce = await otro.desafio()
        const login = await otro.ingresar(token)
        expect(nonce.status, `desafío con Origin ${origin}`).toBe(403)
        expect(await mensaje(nonce.response)).toBe(MENSAJES.origen)
        expect(login.status(), `ingreso con Origin ${origin}`).toBe(403)
        expect(setCookies(nonce.response).join(" "), "no entrega cookie de desafío").not.toContain("googleLoginNonce=")
      } finally {
        await otro.close()
      }
    }
    expect(await certFetches(), "no llegó a verificar el token con Google").toBe(antes)
    expect((await filaUsuario(usuario.id)).googleSub).toBeNull()
  })

  test("TCN-PE-SSO-USR-012 — exige Content-Type application/json", async () => {
    for (const path of [GOOGLE_PATHS.nonce, GOOGLE_PATHS.login]) {
      const response = await cliente.ctx.post(path, { data: "credential=x", headers: { "Content-Type": "application/x-www-form-urlencoded" } })
      expect(response.status(), path).toBe(415)
      expect(await mensaje(response)).toBe(MENSAJES.json)
    }
  })
})

test.describe("HU-0025 — Validación de la credencial de Google (C)", () => {
  test("TCN-PE-SSO-USR-013 — credencial válida de Gmail: inicia sesión y cambia el desafío por la sesión (CA2, CA3)", async () => {
    const usuario = await usuarioQA()
    const { nonce } = await cliente.desafio()
    const payload = claims(usuario.email, nonce)
    const response = await cliente.ingresar(await firmar(payload))

    expect(response.status(), await response.text()).toBe(200)
    const body = await response.json()
    expect(body.user).toMatchObject({ id: usuario.id, email: usuario.email })
    expect(body.token).toEqual(expect.any(String))
    expect(body, "el refresh token viaja solo en cookie HttpOnly").not.toHaveProperty("refreshToken")
    expect(response.headers()["cache-control"]).toContain("no-store")

    const cookies = setCookies(response)
    expect(cookies.find((c) => c.startsWith("refreshToken="))).toMatch(/HttpOnly/i)
    expect(cookies.find((c) => c.startsWith("googleLoginNonce=")), "elimina el desafío").toMatch(/Expires=Thu, 01 Jan 1970|Max-Age=0/i)
    expect((await filaUsuario(usuario.id)).googleSub, "queda vinculado al sub de Google").toBe(payload.sub)
  })

  test("TCN-PE-SSO-USR-014 — sin desafío previo pide reiniciar el inicio de sesión", async () => {
    const usuario = await usuarioQA()
    const response = await cliente.ingresar(await firmar(claims(usuario.email, "b".repeat(64))))
    expect(response.status()).toBe(401)
    expect(await mensaje(response)).toBe(MENSAJES.reiniciar)
  })

  test("TCN-PE-SSO-USR-015 — desafío vencido, alterado o con otro propósito se rechaza", async () => {
    const usuario = await usuarioQA()
    const nonce = "c".repeat(64)
    const token = await firmar(claims(usuario.email, nonce))
    const casos: [string, string][] = [
      ["vencido", cookieDesafio({ purpose: "google-login", nonce, iat: now() - 1200, exp: now() - 600 })],
      ["firmado con otro secreto", cookieDesafio({ purpose: "google-login", nonce, iat: now(), exp: now() + 600 }, "otro-secreto")],
      ["otro propósito", cookieDesafio({ purpose: "refresh", nonce, iat: now(), exp: now() + 600 })],
      ["texto plano", nonce],
    ]
    for (const [caso, valor] of casos) {
      await cliente.ponerCookieDesafio(valor)
      const response = await cliente.ingresar(token)
      expect(response.status(), caso).toBe(401)
      expect(await mensaje(response), caso).toBe(MENSAJES.reiniciar)
    }
    expect((await filaUsuario(usuario.id)).googleSub).toBeNull()
  })

  test("TCN-PE-SSO-USR-016 — el nonce del token debe ser el del desafío de este navegador", async () => {
    const usuario = await usuarioQA()
    const otroNavegador = await ClienteGoogle.abrir()
    try {
      const ajeno = await otroNavegador.desafio()
      await cliente.desafio()
      for (const [caso, nonce] of [["nonce de otro navegador", ajeno.nonce], ["sin nonce", undefined]] as const) {
        const response = await cliente.ingresar(await firmar(claims(usuario.email, nonce)))
        expect(response.status(), caso).toBe(401)
        expect(await mensaje(response), caso).toBe(MENSAJES.verificada)
      }
    } finally {
      await otroNavegador.close()
    }
  })

  test("TCN-PE-SSO-USR-017 — firma falsificada, llave desconocida, sin firma o token mal formado", async () => {
    const usuario = await usuarioQA()
    const { nonce } = await cliente.desafio()
    const payload = claims(usuario.email, nonce)
    const casos: [string, string][] = [
      ["otra llave con el mismo kid", firmarConOtraLlave(payload)],
      ["kid desconocido", await firmar(payload, { kid: "kid-que-google-no-publico" })],
      ["alg none", tokenSinFirma(payload)],
      ["mal formado", "esto.no-es.un-jwt"],
    ]
    for (const [caso, token] of casos) {
      const response = await cliente.ingresar(token)
      expect(response.status(), caso).toBe(401)
      expect(await mensaje(response), caso).toBe(MENSAJES.credencial)
    }
    expect((await filaUsuario(usuario.id)).googleSub).toBeNull()
  })

  test("TCN-PE-SSO-USR-018 — vigencia del token: vencido, emitido en el futuro o demasiado largo", async () => {
    const usuario = await usuarioQA()
    const { nonce } = await cliente.desafio()
    const casos: [string, object][] = [
      ["vencido hace 10 min", { iat: now() - 4200, exp: now() - 600 }],
      ["emitido dentro de 1 h", { iat: now() + 3600, exp: now() + 7200 }],
      ["vigencia de 2 días", { iat: now(), exp: now() + 2 * 86400 }],
    ]
    for (const [caso, tiempos] of casos) {
      const response = await cliente.ingresar(await firmar(claims(usuario.email, nonce, tiempos)))
      expect(response.status(), caso).toBe(401)
      expect(await mensaje(response), caso).toBe(MENSAJES.credencial)
    }
  })

  test("TCN-PE-SSO-USR-019 — token emitido para otra aplicación (audiencia)", async () => {
    const usuario = await usuarioQA()
    const { nonce } = await cliente.desafio()
    const response = await cliente.ingresar(await firmar(claims(usuario.email, nonce, { aud: "otra-app.apps.googleusercontent.com" })))
    expect(response.status()).toBe(401)
    expect(await mensaje(response)).toBe(MENSAJES.credencial)
  })

  test("TCN-PE-SSO-USR-020 — solo acepta los emisores de Google", async () => {
    const usuario = await usuarioQA()
    const { nonce } = await cliente.desafio()
    const falso = await cliente.ingresar(await firmar(claims(usuario.email, nonce, { iss: "https://accounts.google.com.evil.example" })))
    expect(falso.status(), "emisor ajeno").toBe(401)
    expect(await mensaje(falso)).toBe(MENSAJES.credencial)

    const { nonce: otro } = await cliente.desafio()
    const sinEsquema = await cliente.ingresar(await firmar(claims(usuario.email, otro, { iss: "accounts.google.com" })))
    expect(sinEsquema.status(), "Google también emite iss='accounts.google.com'").toBe(200)
  })

  test("TCN-PE-SSO-USR-021 — exige correo verificado por Google (email_verified === true)", async () => {
    const usuario = await usuarioQA()
    const { nonce } = await cliente.desafio()
    for (const [caso, valor] of [["false", false], ['"true" (texto)', "true"], ["ausente", undefined]] as const) {
      const response = await cliente.ingresar(await firmar(claims(usuario.email, nonce, { email_verified: valor })))
      expect(response.status(), caso).toBe(401)
      expect(await mensaje(response), caso).toBe(MENSAJES.verificada)
    }
    expect((await filaUsuario(usuario.id)).googleSub).toBeNull()
  })

  test("TCN-PE-SSO-USR-022 — cuerpo de la solicitud: solo `credential`, texto de 1 a 16384", async () => {
    await cliente.desafio()
    const antes = await certFetches()
    const casos: [string, unknown][] = [
      ["sin credential", {}],
      ["vacío", { credential: "" }],
      ["16385 caracteres", { credential: "x".repeat(16385) }],
      ["número", { credential: 123 }],
      ["campo adicional", { credential: "x", email: "admin@gmail.com" }],
    ]
    for (const [caso, data] of casos) {
      const response = await cliente.ingresar(undefined, { data })
      expect(response.status(), caso).toBe(400)
    }
    const limite = await cliente.ingresar("x".repeat(16384))
    expect(limite.status(), "16384 pasa la validación y llega a Google (credencial inválida)").toBe(401)
    expect(await certFetches()).toBe(antes + 1)
  })

  test("TCN-PE-SSO-USR-023 — un desafío ya usado no sirve para volver a entrar (repetición)", async () => {
    const usuario = await usuarioQA()
    const { nonce } = await cliente.desafio()
    const cookieUsada = (await cliente.cookie("googleLoginNonce"))!.value
    const token = await firmar(claims(usuario.email, nonce))
    expect((await cliente.ingresar(token)).status(), "primer ingreso").toBe(200)

    // Quien capture el token y la cookie del desafío (p. ej. de un equipo compartido de recepción)
    // los vuelve a enviar dentro de los 10 minutos de vigencia.
    await cliente.ponerCookieDesafio(cookieUsada)
    const repetido = await cliente.ingresar(token)
    expect(
      repetido.status(),
      `la misma credencial y el mismo desafío se aceptaron otra vez (${repetido.status()}): el nonce no se invalida al usarse`
    ).toBe(401)
  })
})
