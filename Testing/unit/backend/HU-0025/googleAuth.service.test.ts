import { describe, it, expect, vi, beforeEach } from "vitest"
import jwt from "jsonwebtoken"
import { Prisma } from "@prisma/client"

/**
 * Catálogo de Pruebas — HU-0025 (Autenticación rápida mediante Google OAuth)
 * Módulo A (unitario): reglas del servicio de login con Google — Backend.
 *
 * Se reemplazan Google (verifyIdToken), Prisma y la configuración; las reglas son el código real.
 */
const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  env: {
    GOOGLE_AUTH_CLIENT_ID: "client-qa" as string | undefined,
    GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS: [] as string[],
    corsOrigins: ["http://localhost:5173"],
  },
  prisma: {
    user: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
  },
}))
vi.mock("google-auth-library", () => ({
  OAuth2Client: class {
    verifyIdToken = mocks.verifyIdToken
  },
}))
vi.mock("@back/common/config", () => ({ env: mocks.env }))
vi.mock("@back/lib/prisma", () => ({ default: mocks.prisma }))

import { googleLoginService } from "@back/auth/service/googleAuth.service"
import { createLoginSession } from "@back/auth/service/loginSession"
import { createGoogleNonce, readGoogleNonce } from "@back/auth/utils/googleNonce"
import { googleLoginSchema } from "@back/auth/validators/auth.validator"
import { requireGoogleOrigin } from "@back/auth/middlewares/googleOrigin.middleware"
import { googleLoginNonce } from "@back/auth/controllers/auth.controller"

process.env.JWT_SECRET_KEY = "secreto-unitario-hu25"
process.env.JWT_REFRESH_SECRET_KEY ??= "secreto-refresh-unitario-hu25"

const NONCE = "n".repeat(64)
const SUB = "112233445566778899001"

const usuario = (overrides: Record<string, unknown> = {}) => ({
  id: "u-1",
  email: "ana@gmail.com",
  password: "$2b$hash",
  googleSub: null as string | null,
  isActive: true,
  isEmailVerified: true,
  roles: [{ role: { id: "r-1", name: "ADMISSION" } }],
  ...overrides,
})

/** Google "verifica" el token y devuelve este payload. */
const google = (payload: Record<string, unknown>) =>
  mocks.verifyIdToken.mockResolvedValue({
    getPayload: () => ({ sub: SUB, email: "ana@gmail.com", email_verified: true, nonce: NONCE, ...payload }),
  })

/** Senses tiene un único usuario con ese correo, sin vincular. */
const senses = (user = usuario()) => {
  mocks.prisma.user.findUnique.mockResolvedValue(null)
  mocks.prisma.user.findMany.mockResolvedValue([user])
  mocks.prisma.user.updateMany.mockResolvedValue({ count: 1 })
}

const rechazo = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    const e = error as { statusCode?: number; status?: number; message: string }
    return { status: e.statusCode ?? e.status, message: e.message }
  }
  throw new Error("se esperaba un rechazo")
}

describe("HU-0025 — Configuración y reglas del servicio (A)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.env.GOOGLE_AUTH_CLIENT_ID = "client-qa"
    mocks.env.GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS = []
  })

  it("TCN-PE-SSO-USR-001 — sin GOOGLE_AUTH_CLIENT_ID responde 503 y no contacta a Google", async () => {
    mocks.env.GOOGLE_AUTH_CLIENT_ID = undefined
    expect(await rechazo(googleLoginService("token", NONCE))).toEqual({
      status: 503,
      message: "El inicio de sesión con Google no está configurado",
    })
    expect(mocks.verifyIdToken).not.toHaveBeenCalled()

    const next = vi.fn()
    googleLoginNonce({} as never, { set: vi.fn(), cookie: vi.fn(), json: vi.fn() } as never, next)
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 503 })
  })

  const DOMINIO = "Se requiere Gmail o una cuenta institucional de Google con dominio .edu.pe autorizado"
  it.each([
    // [configuración, correo, hd, ¿entra?]
    [[], "ana@gmail.com", undefined, true],
    [[], "ana@unsa.edu.pe", "unsa.edu.pe", false],
    [["unsa.edu.pe"], "ana@unsa.edu.pe", "unsa.edu.pe", true],
    [["unsa.edu.pe"], "ana@ucsm.edu.pe", "ucsm.edu.pe", false],
    [["unsa.edu.pe"], "ana@posgrado.unsa.edu.pe", "posgrado.unsa.edu.pe", false],
    [["*.edu.pe"], "ana@ucsm.edu.pe", "ucsm.edu.pe", true],
    [["*.edu.pe"], "ana@posgrado.unsa.edu.pe", "posgrado.unsa.edu.pe", true],
    [["*.edu.pe"], "ana@ucsm.edu.pe", undefined, false],
    [["*.edu.pe"], "ana@empresa.com.pe", "empresa.com.pe", false],
    [["*.edu.pe"], "ana@outlook.com", undefined, false],
  ] as [string[], string, string | undefined, boolean][])(
    "TCN-PE-SSO-USR-002 — dominios %j: %s (hd=%s) → %s",
    async (allowed, email, hd, entra) => {
      mocks.env.GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS = allowed
      google({ email, hd })
      senses(usuario({ email }))
      if (entra) {
        await expect(googleLoginService("token", NONCE)).resolves.toMatchObject({ user: { email } })
      } else {
        expect(await rechazo(googleLoginService("token", NONCE))).toEqual({ status: 401, message: DOMINIO })
        expect(mocks.prisma.user.findMany, "no busca usuarios").not.toHaveBeenCalled()
      }
    }
  )

  it("TCN-PE-SSO-USR-004 — vinculación concurrente: compara-y-asigna y resuelve la carrera", async () => {
    google({})
    senses()
    await googleLoginService("token", NONCE)
    expect(mocks.prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: "u-1", googleSub: null, isActive: true, isEmailVerified: true, email: "ana@gmail.com" },
      data: { googleSub: SUB },
    })

    // Otra pestaña con la MISMA cuenta vinculó primero: se acepta.
    senses()
    mocks.prisma.user.updateMany.mockResolvedValue({ count: 0 })
    mocks.prisma.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(usuario({ googleSub: SUB }))
    await expect(googleLoginService("token", NONCE)).resolves.toMatchObject({ user: { id: "u-1" } })

    // Otra cuenta Google ganó la carrera: conflicto.
    senses()
    mocks.prisma.user.updateMany.mockResolvedValue({ count: 0 })
    mocks.prisma.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(usuario({ googleSub: "otro-sub" }))
    expect(await rechazo(googleLoginService("token", NONCE))).toEqual({ status: 409, message: "No se pudo vincular la cuenta de Google" })

    // El sub ya pertenece a otro usuario (índice único).
    senses()
    mocks.prisma.user.updateMany.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "qa" })
    )
    expect(await rechazo(googleLoginService("token", NONCE))).toEqual({
      status: 409,
      message: "La cuenta de Google ya está vinculada a otro usuario",
    })
  })

  it("TCN-PE-SSO-USR-005 — la sesión no expone contraseña ni cuenta Google; el token aún no tiene rol", () => {
    const session = createLoginSession(usuario({ googleSub: SUB }))
    expect(session.user).not.toHaveProperty("password")
    expect(session.user).not.toHaveProperty("googleSub")
    expect(session.user).toMatchObject({ id: "u-1", email: "ana@gmail.com", roles: [{ role: { name: "ADMISSION" } }] })
    expect(jwt.decode(session.token)).not.toHaveProperty("roleId")
    expect(session.refreshToken).toEqual(expect.any(String))
  })

  it("TCN-PE-SSO-USR-006 — desafío firmado: 10 min, propósito propio y firma HS256 del backend", () => {
    const { nonce, cookie } = createGoogleNonce()
    expect(nonce).toMatch(/^[a-f0-9]{64}$/)
    expect(createGoogleNonce().nonce).not.toBe(nonce)
    const payload = jwt.decode(cookie) as jwt.JwtPayload
    expect(payload).toMatchObject({ purpose: "google-login", nonce })
    expect(payload.exp! - payload.iat!).toBe(600)
    expect(readGoogleNonce(cookie)).toBe(nonce)

    const secret = process.env.JWT_SECRET_KEY!
    const invalidas: [string, unknown][] = [
      ["otro propósito", jwt.sign({ purpose: "refresh", nonce }, secret)],
      ["otro secreto", jwt.sign({ purpose: "google-login", nonce }, "otro")],
      ["vencido", jwt.sign({ purpose: "google-login", nonce, exp: Math.floor(Date.now() / 1000) - 1 }, secret)],
      ["alg none", jwt.sign({ purpose: "google-login", nonce }, "", { algorithm: "none" })],
      ["HS512", jwt.sign({ purpose: "google-login", nonce }, secret, { algorithm: "HS512" })],
      ["nonce no textual", jwt.sign({ purpose: "google-login", nonce: 123 }, secret)],
      ["ausente", undefined],
      ["no textual", { nonce }],
    ]
    for (const [caso, valor] of invalidas) {
      expect(() => readGoogleNonce(valor), caso).toThrow("Reinicia el inicio de sesión con Google")
    }
  })

  it("TCN-PE-SSO-USR-007 — el cuerpo admite solo `credential` (texto de 1 a 16384)", () => {
    const valido = (body: unknown) => googleLoginSchema.safeParse({ body }).success
    expect(valido({ credential: "x" })).toBe(true)
    expect(valido({ credential: "x".repeat(16384) })).toBe(true)
    expect(valido({ credential: "x".repeat(16385) })).toBe(false)
    expect(valido({ credential: "" })).toBe(false)
    expect(valido({ credential: 1 })).toBe(false)
    expect(valido({})).toBe(false)
    expect(valido({ credential: "x", nonce: "y" })).toBe(false)
  })

  it("TCN-PE-SSO-USR-008 — middleware de origen: Origin permitido y JSON obligatorios", () => {
    const run = (origin: string | undefined, method = "POST", json = true) => {
      const next = vi.fn()
      requireGoogleOrigin({ method, get: () => origin, is: () => (json ? "application/json" : false) } as never, {} as never, next)
      const error = next.mock.calls[0][0]
      return error ? (error as { statusCode: number }).statusCode : "next"
    }
    expect(run("http://localhost:5173")).toBe("next")
    expect(run(undefined)).toBe(403)
    expect(run("https://evil.example")).toBe(403)
    expect(run("http://localhost:5173/")).toBe(403)
    expect(run("http://localhost:5173", "POST", false)).toBe(415)
    expect(run("http://localhost:5173", "GET", false)).toBe("next")
  })

  it("TCN-PE-SSO-USR-002 — la verificación de Google recibe la audiencia configurada", async () => {
    google({})
    senses()
    await googleLoginService("id-token", NONCE)
    expect(mocks.verifyIdToken).toHaveBeenCalledWith({ idToken: "id-token", audience: "client-qa" })
  })
})
