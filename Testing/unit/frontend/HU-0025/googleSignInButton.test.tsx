import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios"

/**
 * Catálogo de Pruebas — HU-0025 (Autenticación rápida mediante Google OAuth)
 * Módulo G (unitario): GoogleSignInButton — Frontend.
 *
 * Se reemplazan la API de Senses (desafío e ingreso) y Google Identity Services (window.google).
 * El componente lee VITE_GOOGLE_AUTH_CLIENT_ID al cargarse: cada prueba lo importa de nuevo.
 */
const api = vi.hoisted(() => ({ nonce: vi.fn(), login: vi.fn() }))
vi.mock("@/features/auth/api/authApi", () => ({
  requestGoogleLoginNonce: api.nonce,
  googleLoginApi: api.login,
}))

type Callback = (response: { credential?: string }) => void
let callback: Callback | undefined
const initialize = vi.fn((options: { callback: Callback }) => void (callback = options.callback))
const renderButton = vi.fn((parent: HTMLElement) => {
  const button = document.createElement("button")
  button.textContent = "Continuar con Google"
  parent.appendChild(button)
})

async function montar(clientId = "client-qa") {
  vi.resetModules()
  vi.stubEnv("VITE_GOOGLE_AUTH_CLIENT_ID", clientId)
  const { GoogleSignInButton } = await import("@/features/auth/components/GoogleSignInButton")
  const onSuccess = vi.fn()
  render(<GoogleSignInButton onSuccess={onSuccess} />)
  return { onSuccess }
}

/** Error de Axios como el que produce una respuesta HTTP del backend (o sin respuesta: red caída). */
function errorHttp(status?: number, data?: unknown, headers: Record<string, string> = {}) {
  const config = { headers: new AxiosHeaders() }
  const response = status
    ? ({ status, statusText: "", data, headers, config } as unknown as AxiosResponse)
    : undefined
  return new AxiosError("Request failed", status ? "ERR_BAD_RESPONSE" : "ERR_NETWORK", config, {}, response)
}

/** Google entrega una credencial y el backend responde con `error`. Devuelve el mensaje mostrado. */
async function intentar(error: unknown) {
  api.login.mockRejectedValueOnce(error)
  await montar()
  await waitFor(() => expect(callback).toBeDefined())
  callback!({ credential: "id-token" })
  return (await screen.findByRole("alert")).textContent
}

describe("HU-0025 — Botón 'Continuar con Google' (G)", () => {
  beforeEach(() => {
    callback = undefined
    vi.clearAllMocks()
    api.nonce.mockResolvedValue("nonce-qa")
    ;(window as unknown as { google: unknown }).google = { accounts: { id: { initialize, renderButton } } }
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    delete (window as unknown as { google?: unknown }).google
  })

  it.each([
    ["403 sin mensaje", errorHttp(403), "Esta cuenta de Google no tiene un usuario habilitado en Senses."],
    ["409 sin mensaje", errorHttp(409), "Esta cuenta de Google tiene un conflicto de vinculación. Contacta al administrador."],
    ["429 con Retry-After", errorHttp(429, "Too many requests", { "retry-after": "120" }), "Se alcanzó el límite de intentos. Inténtalo de nuevo en 120 segundos."],
    ["429 sin Retry-After", errorHttp(429, "Too many requests"), "Se alcanzó el límite de intentos. Espera un momento antes de volver a intentarlo."],
    ["500 sin mensaje", errorHttp(500), "No se pudo iniciar sesión con Google. Inténtalo nuevamente."],
    ["sin conexión", errorHttp(), "No se pudo conectar con Senses. Revisa tu conexión e inténtalo nuevamente."],
    ["mensaje del backend", errorHttp(403, { message: "La cuenta no está activa o verificada" }), "La cuenta no está activa o verificada"],
  ])("TCN-PE-SSO-USR-056 — %s: muestra un mensaje comprensible", async (_caso, error, esperado) => {
    expect(await intentar(error)).toBe(esperado)
  })

  it("TCN-PE-SSO-USR-056 — 401: avisa y prepara un desafío nuevo automáticamente", async () => {
    expect(await intentar(errorHttp(401))).toBe("La verificación de Google venció. Vuelve a intentarlo.")
    await waitFor(() => expect(api.nonce).toHaveBeenCalledTimes(2))
  })

  it("TCN-PE-SSO-USR-057 — 503 (Google no configurado en el backend): ofrece usar correo y contraseña", async () => {
    expect(await intentar(errorHttp(503, { message: "El inicio de sesión con Google no está configurado" }))).toBe(
      "El inicio de sesión con Google no está configurado. Puedes continuar con tu correo y contraseña."
    )
  })

  it("TCN-PE-SSO-USR-058 — sin client ID: botón deshabilitado, aviso y sin pedir desafío ni cargar Google", async () => {
    await montar("")
    expect(screen.getByRole("button", { name: "Continuar con Google" })).toBeDisabled()
    expect(screen.getByRole("status")).toHaveTextContent("El acceso con Google no está configurado en este entorno.")
    expect(api.nonce).not.toHaveBeenCalled()
    expect(initialize).not.toHaveBeenCalled()
  })

  it("TCN-PE-SSO-USR-058 — éxito: guarda la sesión y avanza a la selección de rol", async () => {
    api.login.mockResolvedValueOnce({ token: "jwt-qa", user: { id: "u-1", email: "ana@gmail.com", roles: [] } })
    const { onSuccess } = await montar()
    await waitFor(() => expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ client_id: "client-qa", nonce: "nonce-qa", auto_select: false })))
    callback!({ credential: "id-token" })
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
    expect(api.login).toHaveBeenCalledWith("id-token")
    const { useAuth } = await import("@/store/auth/auth.store")
    expect(useAuth.getState().accessToken).toBe("jwt-qa")
  })
})
