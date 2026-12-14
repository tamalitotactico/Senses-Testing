import { test, expect } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { sql } from "../../support/db"
import {
  crearColaborador, crearDia, fechaLima, limpiar, llamar, marcajes, marcar, mesLima, registroDe, retroceder,
} from "../../support/asistencia"

/**
 * Catálogo de Pruebas — HU-0026 (Asistencia del personal — Marcaje)
 * Módulos A (estación), B (permisos), C (gestión de RR. HH.), D (evaluación vía API) y E (consulta y reporte).
 * Backend real. Cada prueba usa su propio colaborador QA-E2E-ASI y simula el paso del tiempo en la base.
 */
test.afterAll(limpiar)

test.describe("HU-0026 — Estación de marcaje (A)", () => {
  test("TCN-PE-ASI-RRH-001 — la primera marca del día es una entrada (CA1)", async () => {
    const c = await crearColaborador()
    const r = await marcar(c.dni)
    expect(r.status, r.text).toBe(201)
    expect(registroDe(r).type).toBe("IN")
  })

  test("TCN-PE-ASI-RRH-002 — la segunda marca es una salida (CA1)", async () => {
    const c = await crearColaborador()
    expect((await marcar(c.dni)).status).toBe(201)
    await retroceder(c.id, 61)
    const r = await marcar(c.dni)
    expect(r.status, r.text).toBe(201)
    expect(registroDe(r).type).toBe("OUT")
  })

  test("TCN-PE-ASI-RRH-003 — la tercera marca vuelve a ser entrada (jornada partida) (CA1)", async () => {
    const c = await crearColaborador()
    for (let i = 0; i < 2; i++) {
      expect((await marcar(c.dni)).status).toBe(201)
      await retroceder(c.id, 61)
    }
    const r = await marcar(c.dni)
    expect(r.status, r.text).toBe(201)
    expect(registroDe(r).type).toBe("IN")
  })

  test("TCN-PE-ASI-RRH-004 — un DNI no registrado responde 404 (CA1)", async () => {
    const r = await marcar("69999999")
    expect(r.status, r.text).toBe(404)
    expect(r.body?.message).toMatch(/DNI no registrado/i)
  })

  test("TCN-PE-ASI-RRH-005 — una entrada sin salida de ayer no altera la primera marca de hoy (CA1)", async () => {
    const c = await crearColaborador()
    await sql(`INSERT INTO "AttendanceRecord" (id, "userId", type, "punchedAt", source, "createdAt", "updatedAt")
               VALUES ($1, $2, 'IN', now() - interval '1 day', 'DNI_MANUAL', now(), now())`, [randomUUID(), c.id])
    const r = await marcar(c.dni)
    expect(r.status, r.text).toBe(201)
    expect(registroDe(r).type).toBe("IN")
  })

  test("TCN-PE-ASI-RRH-006 — un DNI de 7 dígitos o con letras se rechaza con 400 (CA1)", async () => {
    for (const dni of ["1234567", "1234567A"]) {
      const r = await marcar(dni)
      expect(r.status, `${dni}: ${r.text}`).toBe(400)
    }
  })

  test("TCN-PE-ASI-RRH-007 — un usuario inactivo con permiso vigente recibe 422 «Permiso vigente» (CA1)", async () => {
    const c = await crearColaborador({ activo: false })
    await sql(`INSERT INTO "EmployeeLeave" (id, "startDate", "endDate", reason, "isActive", "userId", "createdAt", "updatedAt")
               VALUES ($1, now() - interval '1 day', now() + interval '1 day', 'QA-E2E licencia', true, $2, now(), now())`, [randomUUID(), c.id])
    const r = await marcar(c.dni)
    expect(r.status, r.text).toBe(422)
    expect(r.body?.message).toMatch(/Permiso vigente/i)
  })

  test("TCN-PE-ASI-RRH-008 — dos marcas simultáneas del mismo DNI crean un solo marcaje (CA1, CA2)", async () => {
    const c = await crearColaborador()
    const [a, b] = await Promise.all([marcar(c.dni), marcar(c.dni, "hr")])
    expect([a.status, b.status].sort(), `${a.text} | ${b.text}`).toEqual([201, 429])
    expect((await marcajes(c.id)).length).toBe(1)
  })

  test("TCN-PE-ASI-RRH-009 — un usuario inactivo sin permiso recibe 422 «Usuario inactivo» (CA1)", async () => {
    const c = await crearColaborador({ activo: false })
    const r = await marcar(c.dni)
    expect(r.status, r.text).toBe(422)
    expect(r.body?.message).toMatch(/Usuario inactivo/i)
  })

  test("TCN-PE-ASI-RRH-010 — un usuario que no registra asistencia recibe 422 (CA1)", async () => {
    const c = await crearColaborador({ registraAsistencia: false })
    const r = await marcar(c.dni)
    expect(r.status, r.text).toBe(422)
    expect(r.body?.message).toMatch(/No registra asistencia/i)
  })

  test("TCN-PE-ASI-RRH-011 — un segundo marcaje antes de 60 s responde 429 con la espera (CA2)", async () => {
    const c = await crearColaborador()
    expect((await marcar(c.dni)).status).toBe(201)
    await retroceder(c.id, 30)
    const r = await marcar(c.dni)
    expect(r.status, r.text).toBe(429)
    expect(r.body?.message).toMatch(/Espere \d+ segundos/)
    expect((await marcajes(c.id)).length).toBe(1)
  })

  test("TCN-PE-ASI-RRH-012 — a los 60 s del anterior el marcaje se acepta (CA2)", async () => {
    const c = await crearColaborador()
    expect((await marcar(c.dni)).status).toBe(201)
    await retroceder(c.id, 60)
    const r = await marcar(c.dni)
    expect(r.status, r.text).toBe(201)
  })

  test("TCN-PE-ASI-RRH-013 — se deshace un marcaje dentro de los 2 minutos (CA2)", async () => {
    const c = await crearColaborador()
    const m = registroDe(await marcar(c.dni))
    await retroceder(c.id, 60)
    const r = await llamar("admission", "post", `/undo/${m.id}`)
    expect(r.status, r.text).toBe(200)
    expect((await marcajes(c.id))[0].voidedAt).not.toBeNull()
  })

  test("TCN-PE-ASI-RRH-014 — pasados 2 minutos ya no se puede deshacer (CA2)", async () => {
    const c = await crearColaborador()
    const m = registroDe(await marcar(c.dni))
    await retroceder(c.id, 121)
    const r = await llamar("admission", "post", `/undo/${m.id}`)
    expect(r.status, r.text).toBe(400)
    expect(r.body?.message).toMatch(/ventana para deshacer/i)
  })

  test("TCN-PE-ASI-RRH-015 — no se deshace un marcaje que tiene otro posterior (CA2)", async () => {
    const c = await crearColaborador()
    const entrada = registroDe(await marcar(c.dni))
    await retroceder(c.id, 61)
    expect((await marcar(c.dni)).status).toBe(201)
    const r = await llamar("admission", "post", `/undo/${entrada.id}`)
    expect(r.status, r.text).toBe(400)
    expect(r.body?.message).toMatch(/marcajes posteriores/i)
  })

  test("TCN-PE-ASI-RRH-016 — deshacer dos veces el mismo marcaje responde 400 (CA2)", async () => {
    const c = await crearColaborador()
    const m = registroDe(await marcar(c.dni))
    expect((await llamar("admission", "post", `/undo/${m.id}`)).status).toBe(200)
    const r = await llamar("admission", "post", `/undo/${m.id}`)
    expect(r.status, r.text).toBe(400)
    expect(r.body?.message).toMatch(/ya fue deshecho o anulado/i)
  })
})

test.describe("HU-0026 — Permisos de la estación (B)", () => {
  test("TCN-PE-ASI-RRH-018 — Admisión opera la estación (CA1)", async () => {
    const c = await crearColaborador()
    expect((await marcar(c.dni, "admission")).status).toBe(201)
  })

  test("TCN-PE-ASI-RRH-019 — el Psicólogo no opera la estación (CA1)", async () => {
    const c = await crearColaborador()
    const r = await marcar(c.dni, "psychologist")
    expect(r.status, r.text).toBe(403)
  })

  test("TCN-PE-ASI-RRH-020 — Caja no opera la estación (CA1)", async () => {
    const c = await crearColaborador()
    const r = await marcar(c.dni, "cashier")
    expect(r.status, r.text).toBe(403)
  })
})

test.describe("HU-0026 — Gestión de RR. HH. (C)", () => {
  const manual = (userId: string, extra: Record<string, unknown> = {}) => ({
    data: { userId, type: "IN", punchedAt: new Date(Date.now() - 3_600_000).toISOString(), reason: "Olvidó marcar al ingresar", ...extra },
  })

  test("TCN-PE-ASI-RRH-021 — un marcaje manual no se deshace desde la estación (CA3)", async () => {
    const c = await crearColaborador()
    const m = await llamar("hr", "post", "/records/manual", manual(c.id))
    expect(m.status, m.text).toBe(201)
    const id = registroDe(m).id ?? (await marcajes(c.id))[0].id
    const r = await llamar("admission", "post", `/undo/${id}`)
    expect(r.status, r.text).toBe(400)
    expect(r.body?.message).toMatch(/registro manual/i)
  })

  test("TCN-PE-ASI-RRH-022 — RR. HH. registra un marcaje manual con motivo y queda trazado (CA3)", async () => {
    const c = await crearColaborador()
    const r = await llamar("hr", "post", "/records/manual", manual(c.id, { reason: "1234567890" }))
    expect(r.status, r.text).toBe(201)
    const [fila] = await marcajes(c.id)
    expect(fila.source).toBe("MANUAL_ENTRY")
    expect(fila.operatorId, "operador registrado").not.toBeNull()
    expect(fila.reason).toBe("1234567890")
  })

  test("TCN-PE-ASI-RRH-023 — un motivo de 9 caracteres se rechaza (CA3)", async () => {
    const c = await crearColaborador()
    const r = await llamar("hr", "post", "/records/manual", manual(c.id, { reason: "123456789" }))
    expect(r.status, r.text).toBe(400)
  })

  test("TCN-PE-ASI-RRH-024 — un tipo distinto de IN/OUT se rechaza (CA3)", async () => {
    const c = await crearColaborador()
    const r = await llamar("hr", "post", "/records/manual", manual(c.id, { type: "BREAK" }))
    expect(r.status, r.text).toBe(400)
  })

  test("TCN-PE-ASI-RRH-025 — anular un marcaje lo saca del cálculo y conserva el motivo (CA3)", async () => {
    const c = await crearColaborador()
    const m = registroDe(await marcar(c.dni))
    const r = await llamar("hr", "post", `/records/${m.id}/void`, { data: { reason: "Marcó por error otra persona" } })
    expect(r.status, r.text).toBe(200)
    const [fila] = await marcajes(c.id)
    expect(fila.voidedAt).not.toBeNull()
    expect(fila.voidReason).toBe("Marcó por error otra persona")
  })

  test("TCN-PE-ASI-RRH-026 — anular dos veces responde 400 (CA3)", async () => {
    const c = await crearColaborador()
    const m = registroDe(await marcar(c.dni))
    expect((await llamar("hr", "post", `/records/${m.id}/void`, { data: { reason: "Primera anulación QA" } })).status).toBe(200)
    const r = await llamar("hr", "post", `/records/${m.id}/void`, { data: { reason: "Segunda anulación QA" } })
    expect(r.status, r.text).toBe(400)
  })

  test("TCN-PE-ASI-RRH-027 — justificar una tardanza conserva el estado original (CA3)", async () => {
    const c = await crearColaborador()
    const dia = await crearDia(c.id, fechaLima(-1), "TARDANZA", { lateMinutes: 15 })
    const r = await llamar("hr", "patch", `/days/${dia}/justify`, { data: { justification: "Cita médica con constancia" } })
    expect(r.status, r.text).toBe(200)
    const [fila] = await sql<{ status: string; isJustified: boolean; justification: string }>(`SELECT status, "isJustified", justification FROM "AttendanceDay" WHERE id = $1`, [dia])
    expect(fila.isJustified).toBe(true)
    expect(fila.status).toBe("TARDANZA")
  })

  test("TCN-PE-ASI-RRH-028 — Admisión no registra marcajes manuales (CA3)", async () => {
    const c = await crearColaborador()
    const r = await llamar("admission", "post", "/records/manual", manual(c.id))
    expect(r.status, r.text).toBe(403)
  })

  test("TCN-PE-ASI-RRH-029 — el filtro de registros por fechas incluye los bordes (CA3)", async () => {
    const c = await crearColaborador()
    const hoy = fechaLima()
    await llamar("hr", "post", "/records/manual", manual(c.id, { punchedAt: `${hoy}T05:01:00.000Z` })) // 00:01 en Lima
    const r = await llamar("hr", "get", `/records?from=${hoy}&to=${hoy}&userId=${c.id}`)
    expect(r.status, r.text).toBe(200)
    const lista = r.body?.data ?? r.body?.records ?? r.body
    expect(Array.isArray(lista) ? lista.length : -1, r.text.slice(0, 300)).toBe(1)
  })

  test("TCN-PE-ASI-RRH-030 — una fecha imposible (30 de febrero) responde 400 (CA3)", async () => {
    const r = await llamar("hr", "get", "/records?from=2026-02-30")
    expect(r.status, r.text).toBe(400)
  })
})

test.describe("HU-0026 — Días no laborables y política (D)", () => {
  const FERIADO = "2026-10-08" // Combate de Angamos

  test("TCN-PE-ASI-RRH-038 — un día no laborable se evalúa como NO_LABORABLE (CA4)", async () => {
    await sql(`DELETE FROM "AttendanceNonWorkingDay" WHERE date = $1`, [FERIADO])
    const c = await crearColaborador()
    const nw = await llamar("hr", "post", "/non-working-days", { data: { date: FERIADO, description: "QA-E2E Combate de Angamos" } })
    expect(nw.status, nw.text).toBe(201)
    const rec = await llamar("hr", "post", "/days/recalculate", { data: { date: FERIADO, userId: c.id } })
    expect(rec.status, rec.text).toBeLessThan(300)
    const [dia] = await sql<{ status: string }>(`SELECT status FROM "AttendanceDay" WHERE "userId" = $1 AND date = $2`, [c.id, FERIADO])
    expect(dia?.status).toBe("NO_LABORABLE")
  })

  test("TCN-PE-ASI-RRH-039 — registrar dos veces el mismo feriado responde 409 (CA4)", async () => {
    const r = await llamar("hr", "post", "/non-working-days", { data: { date: FERIADO, description: "QA-E2E duplicado" } })
    expect(r.status, r.text).toBe(409)
    await sql(`DELETE FROM "AttendanceNonWorkingDay" WHERE date = $1`, [FERIADO])
  })

  test("TCN-PE-ASI-RRH-040 — una tolerancia de 61 minutos se rechaza (CA4)", async () => {
    const r = await llamar("hr", "put", "/policy", { data: { lateToleranceMinutes: 61 } })
    expect(r.status, r.text).toBe(400)
  })
})

test.describe("HU-0026 — Consulta y reporte (E)", () => {
  test("TCN-PE-ASI-RRH-041 — el Psicólogo consulta solo su asistencia del mes (CA4)", async () => {
    const r = await llamar("psychologist", "get", `/me?month=${mesLima()}`)
    expect(r.status, r.text).toBe(200)
    const [yo] = await sql<{ id: string }>(`SELECT id FROM "User" WHERE email = 'psychologist@gmail.com'`)
    const dias: { userId?: string }[] = r.body?.days ?? []
    expect(dias.every((d) => !d.userId || d.userId === yo.id), "todos los días son suyos").toBe(true)
  })

  test("TCN-PE-ASI-RRH-042 — un mes con formato inválido responde 400 (CA4)", async () => {
    const r = await llamar("psychologist", "get", "/me?month=2026-13")
    expect(r.status, r.text).toBe(400)
  })

  test("TCN-PE-ASI-RRH-043 — RR. HH. exporta el reporte mensual en Excel (CA4)", async () => {
    const api = await (await import("../../support/api")).apiAs("hr")
    const r = await api.get(`/api/v1/attendance/report/export?month=${mesLima()}&format=xlsx`)
    expect(r.status()).toBe(200)
    expect(r.headers()["content-type"]).toMatch(/spreadsheet|excel|octet-stream/)
    const zip = (await r.body()).subarray(0, 2).toString()
    expect(zip, "un .xlsx empieza con la firma PK").toBe("PK")
    await api.dispose()
  })

  test("TCN-PE-ASI-RRH-044 — RR. HH. exporta el reporte mensual en PDF (CA4)", async () => {
    const api = await (await import("../../support/api")).apiAs("hr")
    const r = await api.get(`/api/v1/attendance/report/export?month=${mesLima()}&format=pdf`)
    expect(r.status()).toBe(200)
    expect(r.headers()["content-type"]).toMatch(/pdf/)
    expect((await r.body()).subarray(0, 4).toString()).toBe("%PDF")
    await api.dispose()
  })

  test("TCN-PE-ASI-RRH-045 — un colaborador no ve el reporte general (CA4)", async () => {
    const r = await llamar("psychologist", "get", `/report?month=${mesLima()}`)
    expect(r.status, r.text).toBe(403)
  })
})

test.describe("HU-0026 — Límite de frecuencia (A, al final porque agota al operador)", () => {
  test("TCN-PE-ASI-RRH-017 — un operador no registra más de 30 marcajes por minuto (CA2)", async () => {
    const personas = await Promise.all(Array.from({ length: 32 }, () => crearColaborador()))
    const estados: number[] = []
    for (const p of personas) estados.push((await marcar(p.dni, "admin")).status)
    const primero429 = estados.indexOf(429)
    expect(primero429, `estados: ${estados.join(",")}`).toBeGreaterThanOrEqual(0)
    expect(primero429, "como máximo 30 aceptados en el minuto").toBeLessThanOrEqual(30)
  })
})
