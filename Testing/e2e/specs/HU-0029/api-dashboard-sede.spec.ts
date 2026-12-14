import { randomUUID } from "node:crypto"
import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { limpiarSedes, sembrarSedes, type Sedes } from "../../support/sedes"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0029 (Filtro por sedes en el Dashboard Gerencial) · Módulo B (API).
 * GET /api/v1/dashboard/* con ?locationId=<uuid>. Sedes QA aisladas (ver support/sedes.ts).
 */
test.afterAll(limpiarSedes)

let S: Sedes
test.beforeAll(async () => {
  S = await sembrarSedes()
})

async function get(path: string, params: Record<string, string> = {}, role: RoleKey = "admin") {
  const api = await apiAs(role)
  const t0 = Date.now()
  const r = await api.get(`/api/v1/dashboard/${path}`, { params })
  const ms = Date.now() - t0
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body, ms }
}
const hoyRango = () => ({ from: new Date(`${S.hoy}T00:00:00-05:00`).toISOString(), to: new Date(`${S.hoy}T23:59:59.999-05:00`).toISOString() })

test.describe("HU-0029 — Indicadores recalculados por sede (CA2)", () => {
  test("TCN-PE-SED-GER-004 — horas de trabajo del mes: solo las citas de la sede", async () => {
    const a = await get("total-hours", { locationId: S.a })
    const todas = await get("total-hours")
    expect(a.status).toBe(200)
    expect(a.body).toMatchObject({ hours: 1, appointmentsCount: 1 })
    expect(todas.body.hours).toBeGreaterThanOrEqual(2)
  })

  test("TCN-PE-SED-GER-005 — número de pacientes: solo los atendidos en la sede", async () => {
    expect((await get("patients", { locationId: S.a })).body.count).toBe(1)
    expect((await get("patients", { locationId: S.b })).body.count).toBe(1)
  })

  test("TCN-PE-SED-GER-006 — número de psicólogos: solo los que tienen horario en la sede", async () => {
    expect((await get("psychologists", { locationId: S.a })).body.count).toBe(1)
    expect((await get("psychologists", { locationId: S.b })).body.count).toBe(0)
  })

  test("TCN-PE-SED-GER-007 — casos sociales y particulares por sede", async () => {
    expect((await get("social-cases", { locationId: S.a })).body.count).toBe(1)
    expect((await get("particular-cases", { locationId: S.a })).body.count).toBe(0)
    expect((await get("particular-cases", { locationId: S.b })).body.count).toBe(1)
    expect((await get("social-cases-month", { locationId: S.a })).body.count).toBe(1)
  })

  test("TCN-PE-SED-GER-008 — pacientes por grupo de edad de la sede suman sus pacientes", async () => {
    const r = await get("patients-age-groups", { locationId: S.a })
    expect((r.body as { value: number }[]).reduce((s, g) => s + g.value, 0)).toBe(1)
  })

  test("TCN-PE-SED-GER-009 — una sede sin internos ni citas devuelve ceros, no el consolidado", async () => {
    expect((await get("active-internals", { locationId: S.a })).body.count).toBe(0)
    expect((await get("total-hours", { locationId: S.c })).body.hours).toBe(0)
  })

  test("TCN-PE-SED-GER-010 — sede + período: psicólogos con pacientes solo del día y la sede", async () => {
    const hoy = await get("psychologists-with-patients", { locationId: S.a, ...hoyRango() })
    expect(hoy.body).toEqual([expect.objectContaining({ id: S.psico, patientNumber: 1 })])
    const inicioHoy = new Date(`${S.hoy}T00:00:00-05:00`).getTime()
    const ayer = await get("psychologists-with-patients", {
      locationId: S.a,
      from: new Date(inicioHoy - 86400000).toISOString(),
      to: new Date(inicioHoy - 1).toISOString(),
    })
    expect(ayer.body).toEqual([])
  })

  test("TCN-PE-SED-GER-011 — sede + período: citas por día de la semana", async () => {
    const r = await get("appointments-by-weekday", { locationId: S.a, ...hoyRango() })
    expect((r.body as { appointments: number }[]).reduce((s, d) => s + Number(d.appointments ?? 0), 0)).toBe(1)
  })
})

test.describe("HU-0029 — Validación y permisos del filtro (CA1, CA2)", () => {
  test("TCN-PE-SED-GER-012 — locationId que no es UUID: 400 con mensaje claro", async () => {
    const r = await get("patients", { locationId: "abc" })
    expect(r.status).toBe(400)
    expect(JSON.stringify(r.body)).toContain("ID de sede inválido")
  })

  test("TCN-PE-SED-GER-013 — sede inexistente: 404 'La sede indicada no existe'", async () => {
    const r = await get("patients", { locationId: randomUUID() })
    expect(r.status).toBe(404)
    expect(JSON.stringify(r.body)).toContain("La sede indicada no existe")
  })

  test("TCN-PE-SED-GER-014 — solo Gerencia: Admisión recibe 403 aun filtrando por sede", async () => {
    expect((await get("patients", { locationId: S.a }, "admission")).status).toBe(403)
  })
})

test.describe("HU-0029 — Tiempos de carga al alternar sedes (CA4)", () => {
  test("TCN-PE-SED-GER-015 — cada indicador filtrado por sede responde en menos de 1,5 s", async () => {
    const lentos: string[] = []
    for (const path of ["psychologists", "patients", "total-hours", "social-cases-month", "active-internals", "social-cases", "particular-cases", "patients-age-groups", "psychologists-with-patients", "appointments-by-weekday"]) {
      for (const locationId of [S.a, S.b]) {
        const r = await get(path, { locationId })
        expect(r.status, path).toBe(200)
        if (r.ms > 1500) lentos.push(`${path} ${r.ms} ms`)
      }
    }
    expect(lentos).toEqual([])
  })
})
