import { sql } from "./db"
import { purgar } from "./limpieza"
import { PREFIJO_FIN, limpiarFinanzas, pacienteFin, psicologoQA } from "./finanzas"

/**
 * Datos de HU-0029 (filtro por sede): dos sedes QA nuevas, aisladas del resto de datos, y una inactiva.
 *   Sede A: consultorio OA; el psicólogo QA tiene horario allí; 1 cita SOCIAL de 1 h hoy con el paciente P1.
 *   Sede B: consultorio OB; 1 cita PARTICULAR de 1 h hoy con el paciente P2 (mismo psicólogo, sin horario en B).
 *   Sede C: inactiva, sin consultorios.
 * Así cada indicador filtrado por sede tiene un valor exacto. Prefijo QA-E2E-SED; se borra con limpiarSedes().
 */
export const PREFIJO_SED = "QA-E2E-SED"

export type Sedes = { a: string; b: string; c: string; nombreA: string; nombreC: string; psico: string; hoy: string }

const hoyLima = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)

async function sede(nombre: string, activa = true) {
  const [l] = await sql<{ id: string }>(
    `INSERT INTO "Location" (id, name, "isActive", address, "districtId", "createdAt", "updatedAt")
     SELECT gen_random_uuid()::text, $1, $2, 'Av. QA 123', "districtId", now(), now() FROM "Location" LIMIT 1 RETURNING id`,
    [nombre, activa]
  )
  return l.id
}
async function consultorio(locationId: string, nombre: string) {
  const [o] = await sql<{ id: string }>(
    `INSERT INTO "Office" (id, name, type, capacity, "isActive", "locationId", "createdAt", "updatedAt")
     VALUES (gen_random_uuid()::text, $1, 'INDIVIDUAL', 2, true, $2, now(), now()) RETURNING id`,
    [nombre, locationId]
  )
  return o.id
}
async function cita(officeId: string, userId: string, patientId: string, tipo: "SOCIAL" | "PARTICULAR", dia: string, hora: number) {
  await sql(
    `INSERT INTO "Appointment" (id, "startDate", "endDate", reason, status, "officeId", "userId", "patientId", type, "createdAt", "updatedAt")
     VALUES (gen_random_uuid()::text, $1, $2, $3, 'DONE', $4, $5, $6, $7, now(), now())`,
    [new Date(`${dia}T${String(hora).padStart(2, "0")}:00:00-05:00`), new Date(`${dia}T${String(hora + 1).padStart(2, "0")}:00:00-05:00`), `${PREFIJO_FIN} ${PREFIJO_SED}`, officeId, userId, patientId, tipo]
  )
}

export async function sembrarSedes(): Promise<Sedes> {
  const sufijo = String(Date.now()).slice(-6)
  const nombreA = `${PREFIJO_SED} Sede A ${sufijo}`
  const nombreC = `${PREFIJO_SED} Sede C ${sufijo}`
  const a = await sede(nombreA)
  const b = await sede(`${PREFIJO_SED} Sede B ${sufijo}`)
  const c = await sede(nombreC, false)
  const oa = await consultorio(a, `${PREFIJO_SED} OA`)
  const ob = await consultorio(b, `${PREFIJO_SED} OB`)
  const psico = (await psicologoQA()).id
  await sql(
    `INSERT INTO "WorkSchedule" (id, day, "startTime", "endTime", "userId", "officeId", "createdAt", "updatedAt")
     VALUES (gen_random_uuid()::text, 'MONDAY', '1970-01-01T13:00:00Z', '1970-01-01T17:00:00Z', $1, $2, now(), now())`,
    [psico, oa]
  )
  const hoy = hoyLima()
  const p1 = await pacienteFin()
  const p2 = await pacienteFin()
  await cita(oa, psico, p1.id, "SOCIAL", hoy, 6)
  await cita(ob, psico, p2.id, "PARTICULAR", hoy, 6)
  return { a, b, c, nombreA, nombreC, psico, hoy }
}

export async function limpiarSedes() {
  await limpiarFinanzas()
  const sedes = (await sql<{ id: string }>(`SELECT id FROM "Location" WHERE name LIKE '${PREFIJO_SED}%'`)).map((r) => r.id)
  if (sedes.length) await purgar("Location", sedes)
}
