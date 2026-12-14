import { randomInt } from "node:crypto"
import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { createPatient } from "../../support/data"
import { purgar, purgarPacientes } from "../../support/limpieza"
import { cobro, egreso, limpiarFinanzas, PREFIJO_FIN } from "../../support/finanzas"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0015 (Rol Caja y Registro) · Módulos A, B y C por API.
 * Datos: usuarios qa-e2e-caj.*, ítems "QA-E2E-CAJ …", cobros/egresos QA-E2E-FIN; se borran al terminar.
 */
const PREFIJO = "QA-E2E-CAJ"
test.afterAll(async () => {
  await limpiarFinanzas()
  await purgar("User", (await sql<{ id: string }>(`SELECT id FROM "User" WHERE email LIKE 'qa-e2e-caj.%'`)).map((r) => r.id))
  await sql(`DELETE FROM "InventoryItem" WHERE name LIKE '${PREFIJO}%'`).catch(() => undefined)
  await purgarPacientes((await sql<{ id: string }>(`SELECT id FROM "Patient" WHERE "firstName" = '${PREFIJO}'`)).map((r) => r.id))
})

async function pedir(role: RoleKey, method: "get" | "post" | "put", path: string, data?: unknown, params?: Record<string, string>) {
  const api = await apiAs(role)
  const r = await api[method](path, { data, params } as never)
  const tipo = r.headers()["content-type"] ?? ""
  const body = /json/.test(tipo) ? await r.json().catch(() => null) : null
  await api.dispose()
  return { status: r.status(), body, tipo }
}
const rolId = async (nombre: string) => (await sql<{ id: string }>(`SELECT id FROM "Role" WHERE name = $1`, [nombre]))[0].id
const nuevoUsuarioCaja = async () => {
  const dni = "3" + String(randomInt(0, 10_000_000)).padStart(7, "0")
  return { firstName: PREFIJO, lastName: `Caja ${dni}`, email: `qa-e2e-caj.${dni}@qa.test`, dni, roles: [{ roleId: await rolId("CASHIER") }] }
}

test.describe("HU-0015 — Creación del usuario (A)", () => {
  test("TCN-PE-CAJ-CAJ-001 — Gerencia crea un usuario de Caja (CA1)", async () => {
    const datos = await nuevoUsuarioCaja()
    const r = await pedir("admin", "post", "/api/v1/users", datos)
    expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBe(201)
    const [u] = await sql(`SELECT 1 FROM "User" u JOIN "UserRole" ur ON ur."userId" = u.id JOIN "Role" r ON r.id = ur."roleId" WHERE u.email = $1 AND r.name = 'CASHIER'`, [datos.email])
    expect(u, "el usuario quedó con el rol CASHIER").toBeTruthy()
  })

  test("TCN-PE-CAJ-CAJ-002 — RR. HH. crea un usuario de Caja (CA1)", async () => {
    const r = await pedir("hr", "post", "/api/v1/users", await nuevoUsuarioCaja())
    expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBe(201)
  })

  test("TCN-PE-CAJ-CAJ-003 — Admisión no crea usuarios (CA1)", async () => {
    expect((await pedir("admission", "post", "/api/v1/users", await nuevoUsuarioCaja())).status).toBe(403)
  })
})

test.describe("HU-0015 — Lo que Caja puede hacer (B)", () => {
  test("TCN-PE-CAJ-CAJ-006 — Caja registra un ingreso y se emite el recibo (CA2)", async () => {
    const ingreso = await cobro(120, { como: "cashier" })
    const r = ingreso.respuesta as Record<string, unknown>
    expect(JSON.stringify(r)).toMatch(/receiptNumber|series/)
  })

  test("TCN-PE-CAJ-CAJ-007 — Caja descarga la boleta en PDF (CA2)", async () => {
    const ingreso = await cobro(80)
    const r = await pedir("cashier", "get", `/api/v1/accounting/incomes/${ingreso.id}/receipt.pdf`)
    expect(r.status).toBe(200)
    expect(r.tipo).toContain("application/pdf")
  })

  test("TCN-PE-CAJ-CAJ-008 — Caja ve el registro diario de ingresos con los cobros del día (CA2)", async () => {
    const ingreso = await cobro(95)
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date())
    const r = await pedir("cashier", "get", "/api/v1/accounting/incomes/daily-register", undefined, { date: hoy })
    expect(r.status).toBe(200)
    expect(JSON.stringify(r.body)).toContain(ingreso.id)
  })

  test("TCN-PE-CAJ-CAJ-009 — Caja solicita la corrección de un recibo y queda pendiente (CA2)", async () => {
    const ingreso = await cobro(110)
    const r = await pedir("cashier", "post", `/api/v1/accounting/incomes/${ingreso.id}/change-requests`, { type: "CANCELLATION", reason: `${PREFIJO_FIN} corrección de prueba` })
    expect(r.status).toBe(201)
    const [s] = await sql<{ status: string }>(`SELECT status FROM "ReceiptChangeRequest" WHERE "incomeId" = $1`, [ingreso.id])
    expect(s.status).toBe("PENDING")
  })

  test("TCN-PE-CAJ-CAJ-010 — Caja no aprueba su propia solicitud (CA5)", async () => {
    const ingreso = await cobro(110)
    const sol = await pedir("cashier", "post", `/api/v1/accounting/incomes/${ingreso.id}/change-requests`, { type: "CANCELLATION", reason: `${PREFIJO_FIN} anulación de prueba` })
    const id = sol.body?.id ?? sol.body?.data?.id
    expect((await pedir("cashier", "put", `/api/v1/accounting/income-change-requests/${id}/review`, { status: "APPROVED" })).status).toBe(403)
  })

  test("TCN-PE-CAJ-CAJ-011 — Caja registra un egreso (CA3)", async () => {
    const g = await egreso(30, { registra: "cashier", aprobar: false })
    expect(g.id).toBeTruthy()
  })

  test("TCN-PE-CAJ-CAJ-012 / TCN-PE-CAJ-CAJ-013 — Caja crea y edita un ítem de inventario (CA4)", async () => {
    const cats = await pedir("cashier", "get", "/api/v1/inventory/categories")
    const categoryId = (cats.body?.data ?? cats.body)[0].id
    const alta = await pedir("cashier", "post", "/api/v1/inventory/items", { name: `${PREFIJO} silla`, categoryId, quantity: 2 })
    expect(alta.status, JSON.stringify(alta.body).slice(0, 200)).toBe(201)
    const id = alta.body?.id ?? alta.body?.data?.id
    const edicion = await pedir("cashier", "put", `/api/v1/inventory/items/${id}`, { quantity: 5 })
    expect(edicion.status).toBe(200)
  })
})

test.describe("HU-0015 — Lo que Caja no puede hacer (C)", () => {
  for (const [id, caso, method, path, data] of [
    ["016", "historias clínicas", "get", "/api/v1/clinical-histories", undefined],
    ["017", "evaluaciones y protocolos", "get", "/api/v1/evaluations", undefined],
    ["019", "balance gerencial", "get", "/api/v1/accounting/balance", undefined],
    ["020", "auditoría", "get", "/api/v1/accounting-audit", undefined],
    ["021", "cierre mensual", "post", "/api/v1/accounting/monthly-closes", { year: 2019, month: 1 }],
    ["022", "comisiones", "get", "/api/v1/accounting/commissions/report", undefined],
    ["025", "agendar citas", "post", "/api/v1/appointments", {
      startDate: "2031-03-03T15:00:00.000Z", endDate: "2031-03-03T16:00:00.000Z", reason: "QA-E2E-CAJ",
      officeId: "00000000-0000-4000-8000-000000000001", psychologistId: "00000000-0000-4000-8000-000000000002", patientId: "00000000-0000-4000-8000-000000000003",
    }],
  ] as const) {
    // Casos TCN-PE-CAJ-CAJ-016, TCN-PE-CAJ-CAJ-017, TCN-PE-CAJ-CAJ-019, TCN-PE-CAJ-CAJ-020, TCN-PE-CAJ-CAJ-021, TCN-PE-CAJ-CAJ-022, TCN-PE-CAJ-CAJ-025
    test(`TCN-PE-CAJ-CAJ-${id} — Caja no accede a ${caso} (CA5)`, async () => {
      expect((await pedir("cashier", method, path, data, method === "get" && id === "022" ? { from: "2026-01-01T05:00:00.000Z", to: "2026-02-01T05:00:00.000Z" } : undefined)).status).toBe(403)
    })
  }

  test("TCN-PE-CAJ-CAJ-018 — la ficha del paciente para Caja no trae datos clínicos ni encuesta (CA5)", async () => {
    const p = await createPatient({ marketing: true, body: { firstName: PREFIJO } })
    // La ficha completa le está vedada (403) o llega sin datos clínicos; para cobrar usa el contexto de facturación.
    const r = await pedir("cashier", "get", `/api/v1/patients/${p.id}`)
    expect([200, 403]).toContain(r.status)
    const facturacion = await pedir("cashier", "get", `/api/v1/accounting/patients/${p.id}/billing-context`)
    expect(facturacion.status).toBe(200)
    expect(JSON.stringify(facturacion.body)).toContain(p.dni)
    const sensibles = [...Object.keys(r.status === 200 ? r.body ?? {} : {}), ...Object.keys(facturacion.body?.patient ?? facturacion.body ?? {})].filter((k) => /intake|extraData|clinicalHistory(?!Number)|marketing|survey|mainReason|evaluation|howDidYouFind|incomeRange|religion/i.test(k))
    expect(sensibles, `Caja recibe: ${sensibles.join(", ")}`).toEqual([])
  })

  test("TCN-PE-CAJ-CAJ-023 — Caja no crea usuarios (CA5)", async () => {
    expect((await pedir("cashier", "post", "/api/v1/users", await nuevoUsuarioCaja())).status).toBe(403)
  })
})
