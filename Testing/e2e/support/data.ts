import { apiAs, bodyOf } from "./api"
import { sql } from "./db"
import type { RoleKey } from "../fixtures/users"

// Fábrica de datos de prueba: crea pacientes por la API REAL (igual que el frontend)
// con DNIs únicos, para que las pruebas sean repetibles sobre una base con datos previos.

/** Encuesta comercial/socioeconómica tal como la envía el formulario del frontend. */
export const MARKETING_FLAT = {
  howFoundUs: "Facebook, Recomendación",
  whoReferred: "Rosa Referente QA",
  whatAttractedAttention: "La atención rápida por WhatsApp",
  comparedOtherCenters: "Sí",
  acceptPromotions: "Sí",
  employmentStatus: "Con trabajo",
  workSector: "Tecnología",
  workMode: "Mixto",
  incomeRange: "S/ 1501 - S/ 2500",
  paymentMethods: "Yape, Efectivo",
  acceptDataPolicy: true,
  acceptCommunications: true,
}

/** IDs deterministas del catálogo sembrado por el backend (seed-patient-intake). */
export const CATALOG = {
  optionId: (order: number) => `20000000-0000-4000-8000-${order.toString().padStart(12, "0")}`,
  incomeRangeId: (order: number) => `00000000-0000-4000-8000-${order.toString().padStart(12, "0")}`,
  FACEBOOK: "20000000-0000-4000-8000-000000000003",
  CON_TRABAJO: "20000000-0000-4000-8000-000000000029",
}

export interface CreatedPatient {
  id: string
  dni: string
  firstName: string
  lastName: string
  clinicalHistoryId: string
  displayInt: number
  psychologistId: string | null
}

const randomDigits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("")

export async function districtId(): Promise<string> {
  const [row] = await sql<{ id: string }>(`SELECT id FROM "District" ORDER BY id LIMIT 1`)
  if (!row) throw new Error("No hay distritos en la base. Ejecuta: npm run stack -- -Reset")
  return row.id
}

export async function userIdByEmail(email: string): Promise<string> {
  const [row] = await sql<{ id: string }>(`SELECT id FROM "User" WHERE email = $1`, [email])
  if (!row) throw new Error(`No existe el usuario ${email}`)
  return row.id
}

/** DNI de 8 dígitos que no existe en la base. */
export async function uniqueDni(prefix = "9"): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const dni = prefix + randomDigits(8 - prefix.length)
    const [row] = await sql(`SELECT 1 FROM "Patient" WHERE dni = $1`, [dni])
    if (!row) return dni
  }
  throw new Error(`No se encontró un DNI libre con prefijo ${prefix}`)
}

/** Prefijo que NINGÚN DNI existente contiene (la búsqueda del backend usa "contains"). */
export async function freeDniFragment(length = 5): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const fragment = "96" + randomDigits(length - 2)
    const [row] = await sql(`SELECT 1 FROM "Patient" WHERE dni LIKE $1`, [`%${fragment}%`])
    if (!row) return fragment
  }
  throw new Error("No se encontró un fragmento de DNI libre")
}

export async function basePatientPayload(dni: string) {
  return {
    firstName: "QA",
    lastName: `Paciente ${dni}`,
    dni,
    gender: "FEMALE",
    birthdate: "1990-05-10T00:00:00.000Z",
    birthPlace: "Arequipa",
    educationLevel: "Superior",
    occupation: "Analista",
    maritalStatus: "SINGLE",
    occupationLocation: "Arequipa",
    phoneNumber: "987654321",
    districtId: await districtId(),
    address: "Av. Pruebas 123",
  }
}

export interface CreatePatientOptions {
  dni?: string
  /** true = asignar a psychologist@gmail.com; string = id de psicólogo. */
  psychologist?: boolean | string
  /** true = MARKETING_FLAT; objeto = campos de encuesta propios. */
  marketing?: boolean | Record<string, unknown>
  /** Campos extra/override del cuerpo. */
  body?: Record<string, unknown>
  as?: RoleKey
}

export async function createPatient(options: CreatePatientOptions = {}): Promise<CreatedPatient> {
  const dni = options.dni ?? (await uniqueDni())
  const psychologistId =
    options.psychologist === true
      ? await userIdByEmail("psychologist@gmail.com")
      : typeof options.psychologist === "string"
        ? options.psychologist
        : undefined
  const marketing = options.marketing === true ? MARKETING_FLAT : options.marketing || {}

  const api = await apiAs(options.as ?? "admission")
  try {
    const response = await api.post("/api/v1/patients", {
      data: {
        ...(await basePatientPayload(dni)),
        ...(psychologistId ? { psychologistId } : {}),
        ...marketing,
        ...options.body,
      },
    })
    if (!response.ok()) {
      throw new Error(`No se pudo crear el paciente ${dni}: ${response.status()} ${JSON.stringify(await bodyOf(response))}`)
    }
  } finally {
    await api.dispose()
  }
  const patient = await patientByDni(dni)
  if (!patient) throw new Error(`El paciente ${dni} no quedó en la base`)
  return patient
}

export async function patientByDni(dni: string): Promise<CreatedPatient | undefined> {
  const [row] = await sql<CreatedPatient>(
    `SELECT p.id, p.dni, p."firstName", p."lastName", p."clinicalHistoryId", p."psychologistId",
            ch."displayInt"
       FROM "Patient" p JOIN "ClinicalHistory" ch ON ch.id = p."clinicalHistoryId"
      WHERE p.dni = $1`,
    [dni]
  )
  return row
}

export async function maxDisplayInt(): Promise<number> {
  const [row] = await sql<{ max: number | null }>(`SELECT max("displayInt") AS max FROM "ClinicalHistory"`)
  return Number(row?.max ?? 0)
}

export async function clinicalHistoryCount(): Promise<number> {
  const [row] = await sql<{ n: string }>(`SELECT count(*) AS n FROM "ClinicalHistory"`)
  return Number(row.n)
}

/** Garantiza al menos `n` historias clínicas (crea pacientes si faltan). */
export async function ensureClinicalHistories(n: number) {
  const missing = n - (await clinicalHistoryCount())
  for (let i = 0; i < missing; i++) await createPatient()
}
