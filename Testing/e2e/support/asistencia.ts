import { randomUUID } from "node:crypto"
import { apiAs, bodyOf } from "./api"
import { sql } from "./db"
import type { RoleKey } from "../fixtures/users"

/**
 * Apoyo de HU-0026 (Asistencia del personal).
 * Cada prueba crea su propio colaborador (prefijo QA-E2E-ASI) para que los marcajes de una no
 * activen el anti-doble marcaje ni el orden IN/OUT de otra. El tiempo se simula moviendo
 * `punchedAt` en la base, no esperando.
 */
export const PREFIJO = "QA-E2E-ASI"

const BASE = "/api/v1/attendance"

export interface Colaborador {
  id: string
  dni: string
  firstName: string
  lastName: string
}

/** DNI de 8 dígitos libre en la tabla User. */
export async function dniLibre(): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const dni = "6" + String(Math.floor(Math.random() * 1e7)).padStart(7, "0")
    const [row] = await sql(`SELECT 1 FROM "User" WHERE dni = $1`, [dni])
    if (!row) return dni
  }
  throw new Error("No se encontró un DNI libre")
}

export async function crearColaborador(opts: { activo?: boolean; registraAsistencia?: boolean } = {}): Promise<Colaborador> {
  const id = randomUUID()
  const dni = await dniLibre()
  const firstName = `${PREFIJO}-${dni.slice(-4)}`
  const lastName = "Prueba"
  await sql(
    `INSERT INTO "User" (id, "firstName", "lastName", dni, email, password, "isActive", "isEmailVerified", "attendanceRequired", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, 'x', $6, true, $7, now(), now())`,
    [id, firstName, lastName, dni, `qa-e2e-asi-${dni}@senses.test`, opts.activo ?? true, opts.registraAsistencia ?? true]
  )
  return { id, dni, firstName, lastName }
}

/** Respuesta resumida de la API: estado, cuerpo y texto para los mensajes de error. */
export interface Resp {
  status: number
  body: any
  text: string
}

export async function llamar(role: RoleKey | null, method: "get" | "post" | "put" | "patch" | "delete", path: string, options: Record<string, unknown> = {}): Promise<Resp> {
  const api = await apiAs(role)
  try {
    const r = await api[method](`${BASE}${path}`, options as never)
    const body = await bodyOf(r)
    return { status: r.status(), body, text: typeof body === "string" ? body : JSON.stringify(body) }
  } finally {
    await api.dispose()
  }
}

export const marcar = (dni: string, operador: RoleKey = "admission") => llamar(operador, "post", "/punch", { data: { dni } })

/** Registro de marcaje creado por la estación (la respuesta lo trae en `record`). */
export const registroDe = (r: Resp) => r.body?.record ?? r.body?.data?.record ?? r.body

/** Mueve hacia atrás todos los marcajes del colaborador (simula el paso del tiempo). */
export async function retroceder(userId: string, segundos: number) {
  await sql(`UPDATE "AttendanceRecord" SET "punchedAt" = "punchedAt" - ($2 || ' seconds')::interval WHERE "userId" = $1`, [userId, String(segundos)])
}

export async function marcajes(userId: string) {
  return sql<{ id: string; type: string; source: string; voidedAt: Date | null; voidReason: string | null; operatorId: string | null; reason: string | null }>(
    `SELECT id, type, source, "voidedAt", "voidReason", "operatorId", reason FROM "AttendanceRecord" WHERE "userId" = $1 ORDER BY "punchedAt"`,
    [userId]
  )
}

/** Fecha de hoy en Lima (YYYY-MM-DD) y desplazada en días. */
export function fechaLima(desplazamientoDias = 0): string {
  const d = new Date(Date.now() + desplazamientoDias * 86_400_000)
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(d)
}

export const mesLima = () => fechaLima().slice(0, 7)

/** Inserta un día de asistencia ya evaluado (para justificar o ver en pantalla). */
export async function crearDia(userId: string, date: string, status: string, extra: { lateMinutes?: number } = {}) {
  const id = randomUUID()
  await sql(
    `INSERT INTO "AttendanceDay" (id, "userId", date, "expectedStart", "expectedEnd", "expectedMinutes", status, "lateMinutes", "workedMinutes", "computedAt", "isClosed", "closedAt")
     VALUES ($1, $2, $3, '09:00', '18:00', 540, $4::"AttendanceDayStatus", $5, 0, now(), true, now())`,
    [id, userId, date, status, extra.lateMinutes ?? 0]
  )
  return id
}

/** Borra todo lo creado por estas pruebas (prefijo QA-E2E-ASI). */
export async function limpiar() {
  const users = `SELECT id FROM "User" WHERE "firstName" LIKE '${PREFIJO}-%'`
  await sql(`DELETE FROM "AttendanceRecord" WHERE "userId" IN (${users})`)
  await sql(`DELETE FROM "AttendanceDay" WHERE "userId" IN (${users})`)
  await sql(`DELETE FROM "EmployeeLeave" WHERE "userId" IN (${users})`)
  await sql(`DELETE FROM "User" WHERE "firstName" LIKE '${PREFIJO}-%'`)
}
