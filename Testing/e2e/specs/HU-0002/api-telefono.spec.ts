import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { basePatientPayload, uniqueDni } from "../../support/data"
import { purgarPacientes } from "../../support/limpieza"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0002 (Registro de pacientes con teléfono repetido) · Módulos A y B (API).
 * Pacientes de prueba con nombre QA-E2E-TEL; se borran al terminar.
 */
const PREFIJO = "QA-E2E-TEL"
test.afterAll(async () => {
  await purgarPacientes((await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE "firstName" LIKE '${PREFIJO}%'`)).map((r) => r.id))
})

const telefonoUnico = () => "9" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0")

async function registrar(cambios: Record<string, unknown> = {}, role: RoleKey = "admission") {
  const dni = (cambios.dni as string) ?? (await uniqueDni("5"))
  const api = await apiAs(role)
  const r = await api.post("/api/v1/patients", { data: { ...(await basePatientPayload(dni)), firstName: PREFIJO, ...cambios } })
  const body = await r.json().catch(() => ({}))
  await api.dispose()
  return { status: r.status(), body, dni, mensaje: String(body?.message ?? "") }
}
const existe = async (dni: string) => (await sql(`SELECT 1 FROM "Patient" WHERE dni = $1`, [dni])).length === 1
const idDe = async (dni: string) => (await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE dni = $1`, [dni]))[0].id

async function editar(id: string, cambios: Record<string, unknown>) {
  const api = await apiAs("admission")
  const actual = await (await api.get(`/api/v1/patients/${id}`)).json()
  const base = await basePatientPayload(actual.dni)
  const r = await api.put(`/api/v1/patients/${id}`, { data: { ...base, firstName: actual.firstName, lastName: actual.lastName, ...cambios } })
  const body = await r.json().catch(() => ({}))
  await api.dispose()
  return { status: r.status(), mensaje: String(body?.message ?? "") }
}

test.describe("HU-0002 — Teléfono compartido (A)", () => {
  test("TCN-PE-TEL-ADM-001 — teléfono repetido con DNI distinto se registra (CA1, CA3)", async () => {
    const tel = telefonoUnico()
    const a = await registrar({ phoneNumber: tel })
    const b = await registrar({ phoneNumber: tel })
    expect([a.status, b.status]).toEqual([201, 201])
    expect((await sql(`SELECT 1 FROM "Patient" WHERE "phoneNumber" = $1`, [tel])).length).toBe(2)
  })

  test("TCN-PE-TEL-ADM-002 — tres hermanos con el mismo teléfono (CA1)", async () => {
    const tel = telefonoUnico()
    const estados = [(await registrar({ phoneNumber: tel })).status, (await registrar({ phoneNumber: tel })).status, (await registrar({ phoneNumber: tel })).status]
    expect(estados).toEqual([201, 201, 201])
  })

  test("TCN-PE-TEL-ADM-003 — DNI repetido se rechaza explicando el motivo (CA2)", async () => {
    const a = await registrar()
    const b = await registrar({ dni: a.dni, phoneNumber: telefonoUnico() })
    expect([400, 409]).toContain(b.status)
    expect(b.mensaje, `mensaje: "${b.mensaje}"`).toMatch(/DNI/i)
  })

  test("TCN-PE-TEL-ADM-004 — DNI y teléfono repetidos: se rechaza por DNI, sin culpar al teléfono (CA2)", async () => {
    const tel = telefonoUnico()
    const a = await registrar({ phoneNumber: tel })
    const b = await registrar({ dni: a.dni, phoneNumber: tel })
    expect([400, 409]).toContain(b.status)
    expect(b.mensaje, `mensaje: "${b.mensaje}"`).toMatch(/DNI/i)
    expect(b.mensaje).not.toMatch(/tel[eé]fono/i)
  })

  test("TCN-PE-TEL-ADM-005 — DNI con espacio final responde 400 por formato, no 500 (CA2)", async () => {
    const a = await registrar()
    const b = await registrar({ dni: `${a.dni} ` })
    expect(b.status).toBe(400)
  })

  test("TCN-PE-TEL-ADM-006 — editar un paciente con el teléfono de otro se guarda (CA1)", async () => {
    const tel = telefonoUnico()
    await registrar({ phoneNumber: tel })
    const b = await registrar()
    const r = await editar(await idDe(b.dni), { phoneNumber: tel })
    expect(r.status, r.mensaje).toBe(200)
  })

  test("TCN-PE-TEL-ADM-007 — editar con el DNI de otro paciente se rechaza con mensaje claro (CA2)", async () => {
    const a = await registrar()
    const b = await registrar()
    const r = await editar(await idDe(b.dni), { dni: a.dni })
    expect([400, 409]).toContain(r.status)
    expect(r.mensaje, `mensaje: "${r.mensaje}"`).toMatch(/DNI/i)
    expect(await existe(b.dni), "el paciente B no cambió de DNI").toBe(true)
  })

  test("TCN-PE-TEL-ADM-008 — el Psicólogo no registra pacientes", async () => {
    expect((await registrar({}, "psychologist")).status).toBe(403)
  })
})

test.describe("HU-0002 — Validación de campos (B)", () => {
  for (const [id, caso, telefono, esperado] of [
    ["009", "9 dígitos que empieza en 9", "912345678", 201],
    ["010", "8 dígitos", "98765432", 400],
    ["011", "10 dígitos sin +", "9876543210", 400],
    ["012", "empieza en 8", "887654321", 400],
    ["013", "internacional E.164", "+51987654321", 201],
    ["014", "con espacios", "987 654 321", 400],
  ] as const) {
    // Casos TCN-PE-TEL-ADM-009, TCN-PE-TEL-ADM-010, TCN-PE-TEL-ADM-011, TCN-PE-TEL-ADM-012, TCN-PE-TEL-ADM-013, TCN-PE-TEL-ADM-014
    test(`TCN-PE-TEL-ADM-${id} — teléfono ${caso} → ${esperado}`, async () => {
      const r = await registrar({ phoneNumber: telefono })
      expect(r.status, r.mensaje).toBe(esperado)
    })
  }

  test("TCN-PE-TEL-ADM-015 — DNI de 7 y de 9 dígitos se rechaza", async () => {
    expect((await registrar({ dni: "1234567" })).status).toBe(400)
    expect((await registrar({ dni: "123456789" })).status).toBe(400)
  })

  test("TCN-PE-TEL-ADM-016 — un nombre de solo espacios se rechaza", async () => {
    const r = await registrar({ firstName: "   " })
    expect(r.status, "se guardó con nombre en blanco (BUG-ADS-006)").toBe(400)
  })

  test("TCN-PE-TEL-ADM-017 — fecha de nacimiento futura se rechaza", async () => {
    const r = await registrar({ birthdate: "2030-01-01T00:00:00.000Z" })
    expect(r.status, "se guardó nacido en 2030 (BUG-ADS-007)").toBe(400)
  })

  test("TCN-PE-TEL-ADM-018 — fecha de nacimiento en 1800 se rechaza", async () => {
    expect((await registrar({ birthdate: "1800-01-01T00:00:00.000Z" })).status).toBe(400)
  })
})
