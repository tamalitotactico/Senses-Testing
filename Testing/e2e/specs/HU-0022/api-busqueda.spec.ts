import { randomInt } from "node:crypto"
import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { purgar } from "../../support/limpieza"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0022 (Búsqueda de horarios por nombre o DNI) · Módulo A (API).
 * Psicólogos de prueba con nombres únicos (token aleatorio en el nombre); el correo lleva el
 * prefijo QA-E2E-BPS y se borran al terminar.
 */
const PREFIJO = "qa-e2e-bps"
const tok = Array.from({ length: 5 }, () => "bcdfghjklmnpqrstvwxz"[randomInt(20)]).join("")
type Persona = { id: string; firstName: string; lastName: string; dni: string }
let ana: Persona, anabelino: Persona, inactivo: Persona, interno: Persona

async function crear(firstName: string, lastName: string, rol: "PSYCHOLOGIST" | "INTERNAL", activo = true): Promise<Persona> {
  const dni = "4" + String(randomInt(0, 10_000_000)).padStart(7, "0")
  const [u] = await sql<{ id: string }>(
    `INSERT INTO "User" (id, "firstName", "lastName", dni, email, password, "isActive", "isEmailVerified", "createdAt", "updatedAt")
     SELECT gen_random_uuid()::text, $1, $2, $3, $4, password, $5, true, now(), now() FROM "User" WHERE email = 'admin@gmail.com' RETURNING id`,
    [firstName, lastName, dni, `${PREFIJO}.${dni}@qa.test`, activo]
  )
  await sql(`INSERT INTO "UserRole" ("userId", "roleId") SELECT $1, id FROM "Role" WHERE name = $2`, [u.id, rol])
  return { id: u.id, firstName, lastName, dni }
}

test.beforeAll(async () => {
  ana = await crear(`Ana${tok}`, `Ramírez${tok}`, "PSYCHOLOGIST")
  anabelino = await crear(`Ana${tok}belino`, `Soto${tok}`, "PSYCHOLOGIST")
  inactivo = await crear(`Inactiva${tok}`, `Baja${tok}`, "PSYCHOLOGIST", false)
  interno = await crear(`Interno${tok}`, `Practicas${tok}`, "INTERNAL")
})
test.afterAll(async () => {
  const ids = (await sql<{ id: string }>(`SELECT id FROM "User" WHERE email LIKE '${PREFIJO}.%'`)).map((r) => r.id)
  await purgar("User", ids)
})

async function buscar(searchQuery: string, role: RoleKey = "admission") {
  const api = await apiAs(role)
  const r = await api.get("/api/v1/users/psychologist/search", { params: { searchQuery } })
  const body = await r.json().catch(() => null)
  await api.dispose()
  const lista = (Array.isArray(body) ? body : body?.data ?? []) as { id: string }[]
  return { status: r.status(), ids: lista.map((u) => u.id), lista }
}

test.describe("HU-0022 — Búsqueda por API (A)", () => {
  test("TCN-PE-BPS-ADM-001 — nombre completo (CA1)", async () => {
    expect((await buscar(ana.firstName)).ids).toContain(ana.id)
  })

  test("TCN-PE-BPS-ADM-002 — nombre parcial incluye a todos los que empiezan así (CA1)", async () => {
    const r = await buscar(`Ana${tok}`.slice(0, 6))
    expect(r.ids).toEqual(expect.arrayContaining([ana.id, anabelino.id]))
  })

  test("TCN-PE-BPS-ADM-003 — apellido parcial (CA2)", async () => {
    expect((await buscar(`Ramír${tok}`.slice(0, 5))).ids).toContain(ana.id)
  })

  test("TCN-PE-BPS-ADM-004 — no distingue mayúsculas (CA1)", async () => {
    expect((await buscar(ana.firstName.toUpperCase())).ids).toContain(ana.id)
  })

  test("TCN-PE-BPS-ADM-005 — nombre y apellido juntos (CA1, CA2)", async () => {
    const r = await buscar(`${ana.firstName} ${ana.lastName}`)
    expect(r.ids, "'Nombre Apellido' no encuentra a nadie: cada campo se compara con el texto completo").toContain(ana.id)
  })

  test("TCN-PE-BPS-ADM-006 — sin tildes encuentra apellidos con tilde (CA2)", async () => {
    expect((await buscar(`Ramirez${tok}`)).ids, "'Ramirez' no encuentra 'Ramírez'").toContain(ana.id)
  })

  test("TCN-PE-BPS-ADM-007 — los espacios alrededor no cambian el resultado (CA1)", async () => {
    expect((await buscar(`  ${ana.firstName}  `)).ids).toContain(ana.id)
  })

  test("TCN-PE-BPS-ADM-008 — DNI completo (CA3)", async () => {
    expect((await buscar(ana.dni)).ids, "no busca por DNI").toContain(ana.id)
  })

  test("TCN-PE-BPS-ADM-009 — DNI parcial (CA3)", async () => {
    expect((await buscar(ana.dni.slice(0, 5))).ids, "no busca por DNI").toContain(ana.id)
  })

  test("TCN-PE-BPS-ADM-010 — el DNI de alguien de Caja no devuelve a nadie (CA3)", async () => {
    const [caja] = await sql<{ id: string; dni: string }>(`SELECT id, dni FROM "User" WHERE email = 'cashier@gmail.com'`)
    expect((await buscar(caja.dni)).ids).not.toContain(caja.id)
  })

  test("TCN-PE-BPS-ADM-011 — sin coincidencias: lista vacía con 200", async () => {
    const r = await buscar(`zzz${tok}zzz`)
    expect(r.status).toBe(200)
    expect(r.ids).toEqual([])
  })

  test("TCN-PE-BPS-ADM-013 — un psicólogo inactivo no aparece", async () => {
    expect((await buscar(inactivo.firstName)).ids).not.toContain(inactivo.id)
  })

  test("TCN-PE-BPS-ADM-014 — texto vacío responde sin error", async () => {
    const r = await buscar("")
    expect(r.status).toBe(200)
    expect(Array.isArray(r.lista)).toBe(true)
  })

  test("TCN-PE-BPS-ADM-015 — el Psicólogo no usa el buscador", async () => {
    expect((await buscar("Ana", "psychologist")).status).toBe(403)
    expect(interno.id).toBeTruthy()
  })
})
