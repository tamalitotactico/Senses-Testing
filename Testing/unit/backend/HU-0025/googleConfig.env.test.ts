import { describe, it, expect, vi, afterEach } from "vitest"

/**
 * Catálogo de Pruebas — HU-0025 · Módulo A (unitario): configuración de dominios institucionales.
 * Se importa el env.ts REAL con distintas variables de entorno (un módulo nuevo en cada caso).
 */
const original = { ...process.env }

async function cargarEnv(domains: string | undefined) {
  vi.resetModules()
  if (domains === undefined) delete process.env.GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS
  else process.env.GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS = domains
  return (await import("@back/common/config/env")).env
}

describe("HU-0025 — Configuración de dominios (A)", () => {
  afterEach(() => {
    process.env = { ...original }
    vi.resetModules()
  })

  it("TCN-PE-SSO-USR-003 — normaliza la lista: minúsculas, espacios y duplicados; vacía = solo Gmail", async () => {
    expect((await cargarEnv(" UNSA.edu.pe, unsa.edu.pe ,*.edu.pe,")).GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS).toEqual([
      "unsa.edu.pe",
      "*.edu.pe",
    ])
    expect((await cargarEnv(undefined)).GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS).toEqual([])
  })

  it.each(["@unsa.edu.pe", "https://unsa.edu.pe", "*.com", "gmail.com", "unsa.edu.pe/x", "*.unsa.edu.pe", "-unsa.edu.pe"])(
    "TCN-PE-SSO-USR-003 — un dominio inválido (%s) detiene el arranque del backend",
    async (value) => {
      await expect(cargarEnv(value)).rejects.toThrow("Invalid GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS")
    }
  )
})
