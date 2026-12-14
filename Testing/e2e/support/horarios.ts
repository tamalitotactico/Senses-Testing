import { randomUUID } from "node:crypto"
import { sql } from "./db"
import { districtId } from "./data"
import { apiAs } from "./api"
import type { RoleKey, RoleName } from "../fixtures/users"

/**
 * Datos de prueba de HU-0023 (vista consolidada de horarios por sede).
 *
 * Cada prueba arma su propio escenario en una SEDE NUEVA con consultorios y psicólogos propios,
 * así la matriz consolidada solo contiene lo que la prueba creó y se pueden afirmar valores
 * exactos (bloques, contadores, conflictos) sin depender de los datos sembrados.
 *
 * Se inserta por SQL porque el alta de usuarios por la API envía un correo DENTRO de la
 * transacción y en local no hay SMTP (ver docs/defectos, bloqueos del entorno). Las horas se
 * guardan igual que el alta de usuarios del backend: `1970-01-01THH:MM:00Z`, es decir, los
 * componentes UTC representan la hora de pared de Lima (convención de toda la app).
 */
export type WeekDay = "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY"

const tag = () => randomUUID().slice(0, 8)
const randomDigits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("")

export interface Sede {
  id: string
  name: string
}

export async function nuevaSede(options: { name?: string; active?: boolean } = {}): Promise<Sede> {
  const id = randomUUID()
  const name = options.name ?? `QA HU-0023 Sede ${tag()}`
  await sql(
    `INSERT INTO "Location" (id, name, "isActive", address, "districtId", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, 'Av. Pruebas HU-0023 123', $4, now(), now())`,
    [id, name, options.active ?? true, await districtId()]
  )
  return { id, name }
}

export async function setSedeActiva(id: string, active: boolean) {
  await sql(`UPDATE "Location" SET "isActive" = $2, "updatedAt" = now() WHERE id = $1`, [id, active])
}

export interface Consultorio {
  id: string
  name: string
}

export async function nuevoConsultorio(
  locationId: string,
  name: string,
  options: { active?: boolean; capacity?: number; type?: string } = {}
): Promise<Consultorio> {
  const id = randomUUID()
  await sql(
    `INSERT INTO "Office" (id, name, type, capacity, "isActive", "locationId", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, now(), now())`,
    [id, name, options.type ?? "Terapia", options.capacity ?? 1, options.active ?? true, locationId]
  )
  return { id, name }
}

export interface Usuario {
  id: string
  firstName: string
  lastName: string
  fullName: string
  dni: string
  email: string
}

/** Usuario del personal con los roles indicados (por defecto, psicólogo activo). */
export async function nuevoUsuario(
  firstName: string,
  options: { lastName?: string; roles?: RoleName[]; active?: boolean } = {}
): Promise<Usuario> {
  const id = randomUUID()
  const lastName = options.lastName ?? `QA-${tag()}`
  let dni = ""
  for (let attempt = 0; attempt < 50 && !dni; attempt++) {
    const candidate = "7" + randomDigits(7)
    const [taken] = await sql(`SELECT 1 FROM "User" WHERE dni = $1`, [candidate])
    if (!taken) dni = candidate
  }
  const email = `hu23.${tag()}@qa.test`
  await sql(
    `INSERT INTO "User" (id, "firstName", "lastName", dni, email, password, "isActive", "isEmailVerified", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, 'no-login', $6, true, now(), now())`,
    [id, firstName, lastName, dni, email, options.active ?? true]
  )
  for (const role of options.roles ?? ["PSYCHOLOGIST"]) {
    await sql(`INSERT INTO "UserRole" ("userId", "roleId") SELECT $1, id FROM "Role" WHERE name = $2 LIMIT 1`, [id, role])
  }
  return { id, firstName, lastName, fullName: `${firstName} ${lastName}`, dni, email }
}

export async function setUsuarioActivo(id: string, active: boolean) {
  await sql(`UPDATE "User" SET "isActive" = $2, "updatedAt" = now() WHERE id = $1`, [id, active])
}

/** Bloque laboral recurrente. `start`/`end` en hora de Lima, "HH:MM". */
export async function nuevoHorario(userId: string, officeId: string, day: WeekDay, start: string, end: string): Promise<string> {
  const id = randomUUID()
  await sql(
    `INSERT INTO "WorkSchedule" (id, day, "startTime", "endTime", "userId", "officeId", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, now(), now())`,
    [id, day, `1970-01-01T${start}:00.000`, `1970-01-01T${end}:00.000`, userId, officeId]
  )
  return id
}

/** Permiso del personal. `start`/`end`: "YYYY-MM-DDTHH:MM" en hora de Lima (o ISO completo). */
export async function nuevoPermiso(
  userId: string,
  start: string,
  end: string,
  options: { reason?: string | null; active?: boolean } = {}
): Promise<string> {
  const id = randomUUID()
  await sql(
    `INSERT INTO "EmployeeLeave" (id, "startDate", "endDate", reason, "isActive", "userId", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, now(), now())`,
    [id, utcTimestamp(start), utcTimestamp(end), options.reason === undefined ? "Permiso QA" : options.reason, options.active ?? true, userId]
  )
  return id
}

/**
 * Las columnas DateTime de Prisma son `timestamp without time zone` con el instante en UTC.
 * Postgres DESCARTA el offset de un texto como "…T09:00-05:00" al guardarlo en esas columnas,
 * así que se convierte antes a UTC sin offset ("…T14:00:00.000"), igual que hace Prisma.
 * Acepta "YYYY-MM-DDTHH:MM" (hora de Lima) o un ISO con offset/Z.
 */
export function utcTimestamp(value: string): string {
  const withOffset = /(Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value.length === 16 ? `${value}:00` : value}-05:00`
  return new Date(withOffset).toISOString().replace("Z", "")
}

/** Lunes (YYYY-MM-DD) a `weeksAhead` semanas de hoy: fechas futuras y estables para la corrida. */
export function lunes(weeksAhead = 6): string {
  const date = new Date()
  date.setUTCHours(12, 0, 0, 0)
  date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7 || 7) + 7 * (weeksAhead - 1))
  return date.toISOString().slice(0, 10)
}

/** Suma días a una fecha YYYY-MM-DD. */
export function addDays(dateStr: string, days: number): string {
  const date = new Date(`${dateStr}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** Tipos mínimos de la respuesta de la matriz diaria (contrato observado en Back @ 90c64ac). */
export interface Bloque {
  scheduleId: string
  psychologistId: string
  psychologistName: string
  officeId: string
  officeName: string
  shift: "MORNING" | "AFTERNOON" | "FULL_DAY"
  shiftLabel: string
  startTime: string
  endTime: string
  timeRange: string
  status: "PROGRAMMED" | "PARTIALLY_ON_LEAVE" | "ON_LEAVE"
  statusLabel: string
  leaveReason: string | null
  leaveIntervals: { startAt: string; endAt: string }[]
  isConflict: boolean
  conflictNote: string | null
}

export interface MatrizDiaria {
  date: string
  timeZone: string
  shiftCutoff: string
  dayOfWeek: WeekDay
  location: { id: string; name: string; address: string }
  blocks: Bloque[]
  rows: Record<string, unknown>[]
  matrix: {
    officeId: string
    officeName: string
    hasAssignments: boolean
    morningStatus: string
    morningStatusLabel: string
    morningShifts: Bloque[]
    afternoonStatus: string
    afternoonStatusLabel: string
    afternoonShifts: Bloque[]
    allShifts: Bloque[]
  }[]
  summary: {
    totalOfficesInLocation: number
    assignedOfficesCount: number
    professionalsCount: number
    blocksCount: number
    programmedBlocksCount: number
    partiallyOnLeaveBlocksCount: number
    onLeaveBlocksCount: number
    conflictBlocksCount: number
  }
}

export const MATRIZ = "/api/v1/work-schedules/consolidated-matrix"

/** Endpoints de HU-0023 (todos GET). */
export const ENDPOINTS = {
  diaria: MATRIZ,
  semanal: `${MATRIZ}/weekly`,
  filtros: `${MATRIZ}/filters`,
  exportar: `${MATRIZ}/export`,
  detalle: (officeId: string) => `${MATRIZ}/offices/${officeId}/detail`,
}

/** GET a un endpoint de HU-0023 con el rol indicado (null = sin sesión). Devuelve estado y cuerpo JSON. */
export async function consultar<T = any>(role: RoleKey | null, path: string, params: Record<string, string> = {}) {
  const api = await apiAs(role)
  try {
    const response = await api.get(path, { params })
    const text = await response.text()
    let json: any
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }
    return { status: response.status(), body: json as { status: string; data: T; message?: string } | undefined, text, headers: response.headers() }
  } finally {
    await api.dispose()
  }
}

/** Matriz diaria como Admisión (falla con mensaje claro si no responde 200). */
export async function matrizDiaria(params: { locationId: string; date: string; psychologistId?: string; shift?: string }) {
  const result = await consultar<MatrizDiaria>("admission", ENDPOINTS.diaria, params as Record<string, string>)
  if (result.status !== 200 || !result.body) throw new Error(`La matriz diaria respondió ${result.status}: ${result.text.slice(0, 300)}`)
  return result.body.data
}

/** Busca el bloque de un psicólogo en un consultorio. */
export const bloqueDe = (matriz: MatrizDiaria, user: Usuario, office: Consultorio) =>
  matriz.blocks.find((b) => b.psychologistId === user.id && b.officeId === office.id)
