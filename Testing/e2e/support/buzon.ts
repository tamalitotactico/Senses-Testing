import { randomUUID } from "node:crypto"
import { apiAs } from "./api"
import { sql } from "./db"
import type { RoleKey } from "../fixtures/users"

/**
 * Datos y utilidades de HU-0024 (buzón de sugerencias del personal, gestionado por RR. HH.).
 *
 * Cada prueba marca sus mensajes con un TOKEN único: la bandeja y el reporte filtran por `q`
 * (busca en código y mensaje), así se aíslan los casos de la prueba aunque la base tenga otros.
 */
export const BUZON = "/api/v1/suggestions"

export const token = (prefix = "QA24") => `${prefix}-${randomUUID().slice(0, 8)}`

/** Cuerpo válido del formulario del personal (canal Sistema). */
export const formulario = (overrides: Record<string, unknown> = {}) => ({
  respondentType: "ADMINISTRATIVE_STAFF",
  recordType: "SUGGESTION",
  area: "ORGANIZATION",
  message: `Sugerencia de prueba ${token()}`,
  improvementProposal: null,
  contactConsent: false,
  perceivedImportance: "MEDIUM",
  ...overrides,
})

export interface Respuesta<T = any> {
  status: number
  body: T
  text: string
  headers: Record<string, string>
}

/** Llamada al buzón con el rol indicado (null = sin sesión). Devuelve estado, JSON y texto. */
export async function buzon<T = any>(
  role: RoleKey | null,
  method: "get" | "post" | "patch",
  path = "",
  options: { data?: unknown; params?: Record<string, string>; headers?: Record<string, string> } = {}
): Promise<Respuesta<T>> {
  const api = await apiAs(role)
  try {
    const response = await api[method](`${BUZON}${path}`, options as never)
    const text = await response.text()
    let body: any
    try {
      body = JSON.parse(text)
    } catch {
      body = undefined
    }
    return { status: response.status(), body, text, headers: response.headers() }
  } finally {
    await api.dispose()
  }
}

/** Envía una sugerencia y exige 201. Devuelve el recibo { id, code, status, createdAt }. */
export async function enviar(role: RoleKey, overrides: Record<string, unknown> = {}) {
  const r = await buzon(role, "post", "", { data: formulario(overrides) })
  if (r.status !== 201) throw new Error(`No se pudo enviar la sugerencia como ${role}: ${r.status} ${r.text.slice(0, 300)}`)
  return r.body as { id: string; code: string; status: string; createdAt: string }
}

/** Detalle como RR. HH. */
export async function detalle(id: string) {
  const r = await buzon("hr", "get", `/${id}`)
  if (r.status !== 200) throw new Error(`Detalle ${id}: ${r.status} ${r.text.slice(0, 200)}`)
  return r.body
}

/** PATCH de gestión con la versión vigente (la lee antes si no se indica). */
export async function gestionar(id: string, changes: Record<string, unknown>, expectedVersion?: number) {
  const version = expectedVersion ?? (await detalle(id)).version
  return buzon("hr", "patch", `/${id}`, { data: { expectedVersion: version, ...changes } })
}

/** Fila cruda de la base (incluye columnas que la API no expone). */
export async function filaSugerencia(id: string) {
  const [row] = await sql<Record<string, any>>(`SELECT * FROM "Suggestion" WHERE id = $1`, [id])
  return row
}

export async function historial(id: string) {
  return sql<Record<string, any>>(`SELECT * FROM "SuggestionStatusHistory" WHERE "suggestionId" = $1 ORDER BY version`, [id])
}

/** Mueve la fecha de recepción (y su evento RECEIVED) para pruebas de periodo y tiempos. */
export async function fecharRecepcion(id: string, iso: string) {
  await sql(`UPDATE "Suggestion" SET "createdAt" = $2 WHERE id = $1`, [id, iso])
  await sql(`UPDATE "SuggestionStatusHistory" SET "createdAt" = $2 WHERE "suggestionId" = $1 AND event = 'RECEIVED'`, [id, iso])
}
