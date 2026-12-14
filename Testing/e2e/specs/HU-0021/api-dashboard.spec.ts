import { randomInt } from "node:crypto"
import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { userIdByEmail } from "../../support/data"
import { PREFIJO_FIN, limpiarFinanzas, pacienteFin, psicologoQA } from "../../support/finanzas"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0021 (Filtros del dashboard gerencial) · Módulos A (006), B, C (API).
 * Se siembra UNA cita DONE de 1 h (tipo SOCIAL) de un psicólogo QA en un consultorio, en un día del
 * pasado sin ninguna otra cita. Con ese rango, cada indicador filtrado tiene un valor exacto.
 * Datos QA-E2E-FIN, borrados al terminar.
 */
test.afterAll(limpiarFinanzas)

let dia: string
let desde: string
let hasta: string
let psicoId: string
let oficinaCita: string
let otraOficina: string

async function diaSinCitas(): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const d = `${2016 + randomInt(0, 3)}-${String(randomInt(1, 13)).padStart(2, "0")}-${String(randomInt(1, 28)).padStart(2, "0")}`
    const [ocupado] = await sql(`SELECT 1 FROM "Appointment" WHERE "startDate" >= $1::date - 1 AND "startDate" < $1::date + 2 LIMIT 1`, [d])
    if (!ocupado) return d
  }
  throw new Error("sin día libre de citas")
}

test.beforeAll(async () => {
  dia = await diaSinCitas()
  desde = new Date(`${dia}T00:00:00-05:00`).toISOString()
  hasta = new Date(`${dia}T23:59:59.999-05:00`).toISOString()
  const psico = await psicologoQA()
  psicoId = psico.id
  const paciente = await pacienteFin()
  const oficinas = await sql<{ id: string }>(`SELECT id FROM "Office" ORDER BY "createdAt" LIMIT 2`)
  oficinaCita = oficinas[0].id
  otraOficina = oficinas[1].id
  await sql(`UPDATE "Patient" SET "createdAt" = $2 WHERE id = $1`, [paciente.id, new Date(`${dia}T09:00:00-05:00`)])
  await sql(
    `INSERT INTO "Appointment" (id, "startDate", "endDate", reason, status, "officeId", "userId", "patientId", type, "createdAt", "updatedAt")
     VALUES (gen_random_uuid()::text, $1, $2, $3, 'DONE', $4, $5, $6, 'SOCIAL', now(), now())`,
    [new Date(`${dia}T10:00:00-05:00`), new Date(`${dia}T11:00:00-05:00`), `${PREFIJO_FIN} dashboard`, oficinaCita, psicoId, paciente.id]
  )
})

async function get(path: string, params: Record<string, string> = {}, role: RoleKey = "admin") {
  const api = await apiAs(role)
  const r = await api.get(`/api/v1/dashboard/${path}`, { params })
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body }
}
const rango = () => ({ from: desde, to: hasta })
const sumaCitas = (lista: unknown) => (lista as Record<string, unknown>[]).reduce((s, x) => s + Number(x.count ?? x.appointments ?? x.total ?? 0), 0)

test.describe("HU-0021 — Indicadores con filtro de fechas (A, B)", () => {
  test("TCN-PE-DSH-GER-006 — una fecha inválida responde 400, no 500 (CA1)", async () => {
    const r = await get("psychologists-with-patients", { from: "abc" })
    expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBe(400)
  })

  test("TCN-PE-DSH-GER-008 — pacientes: cuenta solo los del período (CA3)", async () => {
    const r = await get("patients", rango())
    expect(r.status).toBe(200)
    expect(r.body.count, `devolvió ${r.body.count}: el total histórico, ignorando from/to`).toBe(1)
  })

  test("TCN-PE-DSH-GER-009 — horas atendidas: solo las del período (CA3)", async () => {
    const r = await get("total-hours", rango())
    expect(r.body.hours, `devolvió ${r.body.hours} h (horas del mes actual)`).toBe(1)
  })

  test("TCN-PE-DSH-GER-010 — casos sociales: solo los del período (CA3)", async () => {
    const r = await get("social-cases-month", rango())
    expect(r.body.count, `devolvió ${r.body.count} (casos del mes actual)`).toBe(1)
  })

  test("TCN-PE-DSH-GER-011 — psicólogos con pacientes respeta el rango (CA3)", async () => {
    const r = await get("psychologists-with-patients", rango())
    expect(r.status).toBe(200)
    const filas = r.body as { id?: string; psychologistId?: string; patientsCount?: number; count?: number }[]
    expect(filas).toHaveLength(1)
    expect(JSON.stringify(filas[0])).toContain(psicoId)
  })

  test("TCN-PE-DSH-GER-012 — citas por día de la semana respeta el rango (CA3)", async () => {
    const r = await get("appointments-by-weekday", rango())
    expect(r.status).toBe(200)
    expect(sumaCitas(r.body)).toBe(1)
  })

  test("TCN-PE-DSH-GER-013 — grupos de edad: solo pacientes atendidos en el rango (CA3)", async () => {
    const r = await get("patients-age-groups", rango())
    expect(r.status).toBe(200)
    const total = (r.body as Record<string, unknown>[]).reduce((s, g) => s + Number(g.count ?? g.value ?? g.total ?? 0), 0)
    expect(total, `los grupos suman ${total}: cuentan a todos los pacientes`).toBe(1)
  })
})

test.describe("HU-0021 — Filtros por psicólogo y consultorio (C)", () => {
  test("TCN-PE-DSH-GER-015 — horas filtradas por otro psicólogo dan 0 (CA2)", async () => {
    const otro = await userIdByEmail("psychologist@gmail.com")
    const base = await get("total-hours", rango())
    expect(base.body.hours, "precondición: sin filtro de psicólogo el día sembrado tiene 1 h (si no, el filtro no se puede comprobar)").toBe(1)
    const r = await get("total-hours", { ...rango(), psychologistId: otro })
    expect(r.body.hours, "el filtro por psicólogo se ignora").toBe(0)
  })

  test("TCN-PE-DSH-GER-016 — citas filtradas por otro consultorio dan 0 (CA2)", async () => {
    const r = await get("appointments-by-weekday", { ...rango(), officeId: otraOficina })
    expect(sumaCitas(r.body), "el filtro por consultorio se ignora").toBe(0)
    expect(oficinaCita).not.toBe(otraOficina)
  })

  test("TCN-PE-DSH-GER-019 — RR. HH. no usa el tablero (CA2)", async () => {
    expect((await get("patients", {}, "hr")).status).toBe(403)
  })
})
