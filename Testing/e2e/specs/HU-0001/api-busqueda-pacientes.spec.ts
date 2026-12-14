import { randomInt } from "node:crypto"
import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { createPatient, userIdByEmail } from "../../support/data"
import { purgarPacientes } from "../../support/limpieza"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0001 (Búsqueda de pacientes por nombre y apellido) · resultados de la búsqueda.
 * La pantalla /patients envía dni / firstname / lastname a GET /api/v1/patients; aquí se verifica qué
 * devuelve con pacientes de prueba asignados al psicólogo sembrado (para que el Psicólogo también los vea).
 * Nombres con token único; los pacientes llevan el prefijo QA-E2E-BUS y se borran al terminar.
 */
const PREFIJO = "QA-E2E-BUS"
const tok = Array.from({ length: 4 }, () => "bcdfghjklmnpqrstvwxz"[randomInt(20)]).join("")
type P = { id: string; dni: string }
let juanPerez: P, juanDiego: P, delasCasas: P, mariaQuispe: P

test.beforeAll(async () => {
  const psico = await userIdByEmail("psychologist@gmail.com")
  const crear = (firstName: string, lastName: string) => createPatient({ psychologist: psico, body: { firstName: `${firstName}`, lastName: `${lastName} ${PREFIJO}` } })
  juanPerez = await crear(`Juan${tok}`, `Pérez${tok}`)
  juanDiego = await crear(`Juan${tok} Diego`, `Soto${tok}`)
  delasCasas = await crear(`Ana${tok}`, `De las casas${tok}`)
  mariaQuispe = await crear(`Maria${tok}`, `Quispe${tok}`)
})
test.afterAll(async () => {
  await purgarPacientes((await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE "lastName" LIKE '% ${PREFIJO}'`)).map((r) => r.id))
})

/** Admisión usa GET /patients; el Psicólogo, su lista propia GET /patients/list/:id (como "Mis pacientes"). */
async function buscar(params: Record<string, string>, role: RoleKey = "admission") {
  const api = await apiAs(role)
  const ruta = role === "psychologist" ? `/api/v1/patients/list/${await userIdByEmail("psychologist@gmail.com")}` : "/api/v1/patients"
  const r = await api.get(ruta, { params: { page: "1", take: "100", ...params } })
  const body = await r.json()
  await api.dispose()
  const lista = (body.patients ?? body.data ?? []) as { id: string; dni: string; firstName: string; lastName: string }[]
  return { status: r.status(), ids: lista.map((p) => p.id), lista, total: body.total ?? body.totalItems }
}

test.describe("HU-0001 — Búsqueda por DNI", () => {
  test("CPF-HU01-BUS-001 — DNI exacto muestra a ese paciente (CA4)", async () => {
    const r = await buscar({ dni: juanPerez.dni })
    expect(r.ids).toEqual([juanPerez.id])
  })

  test("CPF-HU01-BUS-002 — un dígito muestra los pacientes cuyo DNI lo contiene (CA4)", async () => {
    const digito = juanPerez.dni.slice(-1)
    const r = await buscar({ dni: digito }, "psychologist")
    expect(r.ids).toContain(juanPerez.id)
    expect(r.lista.every((p) => p.dni.includes(digito))).toBe(true)
  })

  test("CPF-HU01-BUS-003 — sin DNI se listan todos los pacientes (CA4)", async () => {
    const r = await buscar({ take: "100" })
    expect(r.status).toBe(200)
    expect(r.ids).toEqual(expect.arrayContaining([juanPerez.id, mariaQuispe.id]))
  })
})

test.describe("HU-0001 — Búsqueda por nombre y apellido", () => {
  test("CPF-HU01-BUS-007 — solo nombre: pacientes cuyo nombre contiene el texto (CA1)", async () => {
    const r = await buscar({ firstname: `Juan${tok}` })
    expect(r.ids.sort()).toEqual([juanPerez.id, juanDiego.id].sort())
  })

  test("CPF-HU01-BUS-008 — solo apellido: pacientes cuyo apellido contiene el texto (CA2)", async () => {
    const r = await buscar({ lastname: `Pérez${tok}` }, "psychologist")
    expect(r.ids).toEqual([juanPerez.id])
  })

  test("CPF-HU01-BUS-009 — nombre Y apellido combinados (CA1, CA2)", async () => {
    const r = await buscar({ firstname: `Juan${tok}`, lastname: `Pérez${tok}` })
    expect(r.ids).toEqual([juanPerez.id])
  })

  test("CPF-HU01-BUS-010 — una letra en el nombre busca coincidencias parciales (CA1)", async () => {
    const r = await buscar({ firstname: "J" }, "psychologist")
    expect(r.ids).toEqual(expect.arrayContaining([juanPerez.id, juanDiego.id]))
    expect(r.lista.every((p) => /j/i.test(p.firstName))).toBe(true)
  })

  test("CPF-HU01-BUS-011 — una letra en el apellido busca coincidencias parciales (CA2)", async () => {
    const r = await buscar({ lastname: "P" })
    expect(r.ids).toContain(juanPerez.id)
    expect(r.lista.every((p) => /p/i.test(p.lastName))).toBe(true)
  })

  test("CPF-HU01-BUS-012 — nombre y apellido vacíos listan a todos (CA1)", async () => {
    const r = await buscar({}, "psychologist")
    expect(r.ids).toEqual(expect.arrayContaining([juanPerez.id, mariaQuispe.id]))
  })

  test("CPF-HU01-BUS-019 — nombre compuesto con espacio (CA1)", async () => {
    const r = await buscar({ firstname: `Juan${tok} Diego` }, "psychologist")
    expect(r.ids).toEqual([juanDiego.id])
  })

  test("CPF-HU01-BUS-020 — apellido compuesto con espacio (CA2)", async () => {
    const r = await buscar({ lastname: `De las casas${tok}` }, "psychologist")
    expect(r.ids).toEqual([delasCasas.id])
  })
})
