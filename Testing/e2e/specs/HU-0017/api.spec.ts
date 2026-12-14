import { test, expect } from "@playwright/test"
import { apiAs, bodyOf } from "../../support/api"
import { sql } from "../../support/db"
import { basePatientPayload, createPatient, ensureClinicalHistories, maxDisplayInt, patientByDni, uniqueDni } from "../../support/data"

/**
 * Catálogo de Pruebas — HU-0017 (Formato de nomenclatura correlativa de Historias Clínicas)
 * Módulo B: API GET /api/v1/clinical-histories — validación, autorización, correlativo y orden.
 * Contra el backend REAL (Back/) y la base de pruebas.
 */
const LIST = "/api/v1/clinical-histories"
type History = { id: string; displayInt: number; patient: { dni: string; psychologistId: string | null } | null }

test.describe("HU-0017 — API de Historias Clínicas", () => {
  test("TCN-PE-HCL-GER-011 — page = 0 se rechaza con 400", async () => {
    const api = await apiAs("admin")
    expect((await api.get(`${LIST}?page=0&take=10`)).status()).toBe(400)
  })

  test("TCN-PE-HCL-GER-012 — take = 0 se rechaza con 400", async () => {
    const api = await apiAs("admin")
    expect((await api.get(`${LIST}?page=1&take=0`)).status()).toBe(400)
  })

  test("TCN-PE-HCL-GER-013 — page no numérico se rechaza con 400", async () => {
    const api = await apiAs("admin")
    expect((await api.get(`${LIST}?page=abc&take=10`)).status()).toBe(400)
  })

  test("TCN-PE-HCL-GER-014 — sin page/take responde 200 con valores por defecto", async () => {
    const api = await apiAs("admin")
    const response = await api.get(LIST)
    expect(response.status(), JSON.stringify(await bodyOf(response)).slice(0, 300)).toBe(200)
    expect((await response.json()).clinicalHistories.length).toBeGreaterThan(0)
  })

  test("TCN-PE-HCL-GER-015 — sin sesión responde 401", async () => {
    const api = await apiAs(null)
    expect((await api.get(`${LIST}?page=1&take=10`)).status()).toBe(401)
  })

  test("TCN-PE-HCL-GER-016 — el Psicólogo no lista historias ajenas", async () => {
    const psychologistId = (await sql<{ id: string }>(`SELECT id FROM "User" WHERE email = 'psychologist@gmail.com'`))[0].id
    const api = await apiAs("psychologist")
    const response = await api.get(`${LIST}?page=1&take=100`)
    if (response.status() === 200) {
      const foreign = ((await response.json()).clinicalHistories as History[]).filter((h) => h.patient?.psychologistId !== psychologistId)
      expect(foreign, "El psicólogo recibe historias de pacientes que no son suyos").toEqual([])
    } else {
      expect(response.status()).toBe(403)
    }
  })

  test("TCN-PE-HCL-GER-041 — Admisión (actor de la HU) puede consultar el listado", async () => {
    const api = await apiAs("admission")
    const response = await api.get(`${LIST}?page=1&take=10`)
    expect(response.status(), `Respuesta: ${JSON.stringify(await bodyOf(response)).slice(0, 200)}`).toBe(200)
  })

  test("TCN-PE-HCL-GER-030 — búsqueda por DNI exacto devuelve solo esa historia (CA2)", async () => {
    const patient = await createPatient()
    const api = await apiAs("admin")
    const body = await (await api.get(`${LIST}?page=1&take=10&search=${patient.dni}`)).json()
    expect(body.clinicalHistories.map((h: History) => h.patient?.dni)).toEqual([patient.dni])
  })

  test("TCN-PE-HCL-GER-031 — búsqueda por DNI parcial devuelve solo coincidencias (CA2)", async () => {
    const patient = await createPatient()
    const fragment = patient.dni.slice(2, 6)
    const api = await apiAs("admin")
    const body = await (await api.get(`${LIST}?page=1&take=100&search=${fragment}`)).json()
    const dnis: string[] = body.clinicalHistories.map((h: History) => h.patient?.dni)
    expect(dnis).toContain(patient.dni)
    for (const dni of dnis) expect(dni).toContain(fragment)
  })

  test("TCN-PE-HCL-GER-005 — búsqueda por código 'HC-n' devuelve esa historia (CA2)", async () => {
    const patient = await createPatient()
    const api = await apiAs("admin")
    const body = await (await api.get(`${LIST}?page=1&take=10&search=HC-${patient.displayInt}`)).json()
    expect(
      body.clinicalHistories.map((h: History) => h.displayInt),
      "El backend compara el texto 'HC-n' contra el DNI"
    ).toEqual([patient.displayInt])
  })

  test("TCN-PE-HCL-GER-017 — pacientes nuevos reciben correlativos consecutivos (CA3)", async () => {
    const before = await maxDisplayInt()
    const first = await createPatient()
    const second = await createPatient()
    expect([first.displayInt, second.displayInt]).toEqual([before + 1, before + 2])
  })

  test("TCN-PE-HCL-GER-040 — un registro rechazado no deja huecos en la numeración (CA3)", async () => {
    const existing = await createPatient()
    const before = await maxDisplayInt()
    const api = await apiAs("admission")
    const duplicate = await api.post("/api/v1/patients", { data: await basePatientPayload(existing.dni) })
    expect(duplicate.ok(), "Precondición: el DNI duplicado debe rechazarse").toBe(false)
    const next = await createPatient()
    expect(
      next.displayInt,
      `El intento fallido consumió un número: se saltó de HC-${before} a HC-${next.displayInt}`
    ).toBe(before + 1)
  })

  test("TCN-PE-HCL-GER-044 — no se puede registrar dos pacientes con el mismo DNI (identificador clave)", async () => {
    const existing = await createPatient()
    const api = await apiAs("admission")
    const response = await api.post("/api/v1/patients", { data: { ...(await basePatientPayload(existing.dni)), firstName: "Otro" } })
    expect(response.status()).toBeGreaterThanOrEqual(400)
    expect(response.status()).toBeLessThan(500)
    expect((await patientByDni(existing.dni))?.firstName).toBe("QA")
  })

  test("TCN-PE-HCL-GER-033 — orden cronológico estricto aunque una historia se haya actualizado (CA3)", async () => {
    await ensureClinicalHistories(12)
    const [oldest] = await sql<{ displayInt: number }>(`SELECT "displayInt" FROM "ClinicalHistory" ORDER BY "displayInt" LIMIT 1`)
    // Cualquier UPDATE sobre la fila (p. ej. updatedAt) la mueve de posición física en PostgreSQL (MVCC).
    await sql(`UPDATE "ClinicalHistory" SET "updatedAt" = now() WHERE "displayInt" = $1`, [oldest.displayInt])
    const api = await apiAs("admin")
    const page1: number[] = (await (await api.get(`${LIST}?page=1&take=10`)).json()).clinicalHistories.map((h: History) => h.displayInt)
    const page2: number[] = (await (await api.get(`${LIST}?page=2&take=10`)).json()).clinicalHistories.map((h: History) => h.displayInt)
    const all = [...page1, ...page2]
    expect(all, "Sin ORDER BY la historia actualizada cambia de lugar").toEqual([...all].sort((a, b) => a - b))
    expect(page1[0]).toBe(oldest.displayInt)
  })

  test("TCN-PE-HCL-GER-042 — el Psicólogo ve el detalle de SU paciente y no el de otros", async () => {
    const own = await createPatient({ psychologist: true })
    const other = await createPatient()
    const api = await apiAs("psychologist")
    expect((await api.get(`${LIST}/${own.clinicalHistoryId}`)).status()).toBe(200)
    expect((await api.get(`${LIST}/${other.clinicalHistoryId}`)).status()).toBe(403)
  })

  test("TCN-PE-HCL-GER-017 — el correlativo del paciente nuevo aparece en el listado de Gerencia", async () => {
    const patient = await createPatient({ dni: await uniqueDni("95") })
    const api = await apiAs("admin")
    const body = await (await api.get(`${LIST}?page=1&take=10&search=${patient.dni}`)).json()
    expect(body.clinicalHistories[0]?.displayInt).toBe(patient.displayInt)
  })
})
