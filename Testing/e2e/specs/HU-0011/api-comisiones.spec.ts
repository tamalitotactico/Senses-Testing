import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { userIdByEmail } from "../../support/data"
import {
  cambioAprobado,
  cierreMensual,
  cobro,
  diasLibres,
  enLima,
  limpiarFinanzas,
  mesLibre,
  psicologoQA,
  sumarDias,
} from "../../support/finanzas"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0011 (Comisiones de psicólogos) · Módulos A (008), B, C y D por API.
 * Cada caso usa su propio psicólogo QA (con su tasa) y días del pasado sin otros movimientos,
 * así el reporte filtrado por ese psicólogo contiene solo lo sembrado. Datos QA-E2E-FIN.
 */
test.afterAll(limpiarFinanzas)

const BASE = "/api/v1/accounting/commissions"
const iso = (dia: string) => new Date(`${dia}T00:00:00-05:00`).toISOString()

async function get(role: RoleKey, path: string, params?: Record<string, string>) {
  const api = await apiAs(role)
  const r = await api.get(path, { params })
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body }
}
async function send(role: RoleKey, method: "post" | "patch", path: string, data?: unknown) {
  const api = await apiAs(role)
  const r = await api[method](path, data === undefined ? undefined : { data })
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body }
}

/** Fila del reporte de comisiones de un psicólogo en [desde, hasta) de Lima. */
async function filaReporte(psicologoId: string, desde: string, hastaExcl: string) {
  const r = await get("admin", `${BASE}/report`, { from: iso(desde), to: iso(hastaExcl), psychologistId: psicologoId })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return (r.body.data as { psychologist: { id: string }; grossIncome: string; commissionAmount: string | null; calculationStatus: string }[]).find(
    (f) => f.psychologist.id === psicologoId
  )
}

test.describe("HU-0011 — Cálculo y recibos que cuentan (A, B)", () => {
  test("TCN-PE-CRE-GER-008 — un cobro sin tasa vigente aparece con la comisión pendiente de tasa (CA2, CA6)", async () => {
    const psico = await psicologoQA()
    const [dia] = await diasLibres()
    await cobro(200, { psicologo: psico.id, paidAt: enLima(dia, "10:00") })
    const fila = await filaReporte(psico.id, dia, sumarDias(dia, 1))
    expect(fila, "el psicólogo desaparece del reporte cuando no tiene tasa").toBeTruthy()
    expect(fila!.calculationStatus).toBe("MISSING_COMMISSION_RATE")
    expect(Number(fila!.grossIncome)).toBe(200)
  })

  test("TCN-PE-CRE-GER-009 — un recibo emitido genera comisión (CA4)", async () => {
    const psico = await psicologoQA(40)
    const [dia] = await diasLibres()
    await cobro(200, { psicologo: psico.id, paidAt: enLima(dia, "10:00") })
    const fila = await filaReporte(psico.id, dia, sumarDias(dia, 1))
    expect({ bruto: Number(fila?.grossIncome), comision: Number(fila?.commissionAmount) }).toEqual({ bruto: 200, comision: 80 })
  })

  test("TCN-PE-CRE-GER-010 — un recibo anulado deja de generar comisión (CA4)", async () => {
    const psico = await psicologoQA(40)
    const [dia] = await diasLibres()
    const ingreso = await cobro(200, { psicologo: psico.id, paidAt: enLima(dia, "10:00") })
    await cambioAprobado(ingreso.id, "CANCELLATION")
    const fila = await filaReporte(psico.id, dia, sumarDias(dia, 1))
    expect(fila ? Number(fila.commissionAmount) : 0, "comisión tras anular").toBe(0)
  })

  test("TCN-PE-CRE-GER-011 — un recibo con anulación solicitada se marca 'en revisión' en el reporte (CA4)", async () => {
    const psico = await psicologoQA(40)
    const [dia] = await diasLibres()
    const ingreso = await cobro(200, { psicologo: psico.id, paidAt: enLima(dia, "10:00") })
    await cambioAprobado(ingreso.id, "CANCELLATION", {}, undefined, false)
    const r = await get("admin", `${BASE}/report`, { from: iso(dia), to: iso(sumarDias(dia, 1)), psychologistId: psico.id })
    const texto = JSON.stringify(r.body)
    expect(texto, "el reporte cuenta el recibo sin indicar que su anulación está en revisión").toMatch(/CANCELLATION_REQUESTED|en revisi[oó]n|UNDER_REVIEW|pending/i)
  })

  test("TCN-PE-CRE-GER-012 — una corrección que baja el monto recalcula la comisión (CA1)", async () => {
    const psico = await psicologoQA(40)
    const [dia] = await diasLibres()
    const ingreso = await cobro(200, { psicologo: psico.id, paidAt: enLima(dia, "10:00") })
    await cambioAprobado(ingreso.id, "CORRECTION", {}, {
      totalAmount: 150,
      paymentMethod: "CASH",
      paidAt: enLima(dia, "10:00"),
      allocations: [{ appointmentId: ingreso.citaId, amount: 150 }],
    })
    const fila = await filaReporte(psico.id, dia, sumarDias(dia, 1))
    expect({ bruto: Number(fila?.grossIncome), comision: Number(fila?.commissionAmount) }).toEqual({ bruto: 150, comision: 60 })
  })
})

test.describe("HU-0011 — Ciclo de pago (C)", () => {
  let comisionId: string
  let psicoId: string

  test.beforeAll(async () => {
    const psico = await psicologoQA(40)
    psicoId = psico.id
    const mes = await mesLibre()
    await cobro(300, { psicologo: psico.id, paidAt: enLima(mes.dia(10), "10:00") })
    await cierreMensual(mes.year, mes.month, true)
    const [c] = await sql<{ id: string; paymentStatus: string }>(`SELECT id, "paymentStatus" FROM "PsychologistCommission" WHERE "psychologistId" = $1`, [psico.id])
    comisionId = c.id
  })

  test("TCN-PE-CRE-GER-016 — RR. HH. no puede marcar el pago (CA7)", async () => {
    expect((await send("hr", "patch", `${BASE}/${comisionId}/pay`)).status).toBe(403)
  })

  test("TCN-PE-CRE-GER-017 — filtrar por estado devuelve solo ese estado (CA5)", async () => {
    const r = await get("admin", BASE, { status: "READY_FOR_PAYMENT", take: "100" })
    expect(r.status).toBe(200)
    const lista = (r.body.data ?? r.body) as { id: string; paymentStatus: string }[]
    expect(lista.map((c) => c.id)).toContain(comisionId)
    expect(new Set(lista.map((c) => c.paymentStatus))).toEqual(new Set(["READY_FOR_PAYMENT"]))
  })

  test("TCN-PE-CRE-GER-013 — Gerencia marca la comisión como pagada y queda en auditoría (CA5)", async () => {
    const r = await send("admin", "patch", `${BASE}/${comisionId}/pay`)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    const [fila] = await sql<{ paymentStatus: string; paidById: string | null }>(`SELECT "paymentStatus", "paidById" FROM "PsychologistCommission" WHERE id = $1`, [comisionId])
    expect(fila).toEqual({ paymentStatus: "PAID", paidById: await userIdByEmail("admin@gmail.com") })
    const [log] = await sql(`SELECT 1 FROM "AccountingAuditLog" WHERE "entityId" = $1 AND action = 'PAY'`, [comisionId])
    expect(log, "registro de auditoría del pago").toBeTruthy()
  })

  test("TCN-PE-CRE-GER-014 — pagar otra vez una comisión pagada se rechaza (CA5)", async () => {
    const r = await send("admin", "patch", `${BASE}/${comisionId}/pay`)
    expect([400, 409]).toContain(r.status)
    const [{ n }] = await sql<{ n: string }>(`SELECT count(*) AS n FROM "AccountingAuditLog" WHERE "entityId" = $1 AND action = 'PAY'`, [comisionId])
    expect(Number(n), "no se duplica el pago").toBe(1)
  })

  test("TCN-PE-CRE-GER-015 — una comisión pendiente (cierre sin aprobar) no se puede pagar (CA5)", async () => {
    const psico = await psicologoQA(40)
    const mes = await mesLibre()
    await cobro(100, { psicologo: psico.id, paidAt: enLima(mes.dia(5), "10:00") })
    await cierreMensual(mes.year, mes.month, false)
    const [c] = await sql<{ id: string; paymentStatus: string }>(`SELECT id, "paymentStatus" FROM "PsychologistCommission" WHERE "psychologistId" = $1`, [psico.id])
    expect(c.paymentStatus).toBe("PENDING")
    expect((await send("admin", "patch", `${BASE}/${c.id}/pay`)).status).toBe(400)
    expect(psicoId).toBeTruthy()
  })
})

test.describe("HU-0011 — Tasas y reporte (D)", () => {
  test("TCN-PE-CRE-GER-018 — se aceptan tasas de 0 % y de 100 % (CA2)", async () => {
    const a = await psicologoQA()
    const b = await psicologoQA()
    expect((await send("admin", "post", `${BASE}/rates`, { psychologistId: a.id, percentage: 0 })).status).toBe(201)
    expect((await send("admin", "post", `${BASE}/rates`, { psychologistId: b.id, percentage: 100 })).status).toBe(201)
  })

  test("TCN-PE-CRE-GER-019 — tasas de 100.01 % y negativas se rechazan (CA2)", async () => {
    const p = await psicologoQA()
    expect((await send("admin", "post", `${BASE}/rates`, { psychologistId: p.id, percentage: 100.01 })).status).toBe(400)
    expect((await send("admin", "post", `${BASE}/rates`, { psychologistId: p.id, percentage: -1 })).status).toBe(400)
  })

  test("TCN-PE-CRE-GER-020 — no se configura tasa a un usuario que no es psicólogo (CA2)", async () => {
    const r = await send("admin", "post", `${BASE}/rates`, { psychologistId: await userIdByEmail("cashier@gmail.com"), percentage: 30 })
    expect(r.status).toBe(400)
  })

  test("TCN-PE-CRE-GER-021 — reporte por psicólogo y período: una fila por psicólogo y suma de sus recibos (CA6)", async () => {
    const a = await psicologoQA(40)
    const b = await psicologoQA(50)
    const [dia] = await diasLibres()
    await cobro(100, { psicologo: a.id, paidAt: enLima(dia, "09:00") })
    await cobro(60, { psicologo: a.id, paidAt: enLima(dia, "10:00") })
    await cobro(200, { psicologo: b.id, paidAt: enLima(dia, "11:00") })
    const r = await get("admin", `${BASE}/report`, { from: iso(dia), to: iso(sumarDias(dia, 1)), take: "100" })
    expect(r.status).toBe(200)
    const filas = (r.body.data as { psychologist: { id: string }; grossIncome: string; commissionAmount: string }[]).filter((f) => [a.id, b.id].includes(f.psychologist.id))
    expect(filas).toHaveLength(2)
    const de = (id: string) => filas.find((f) => f.psychologist.id === id)!
    expect({ bruto: Number(de(a.id).grossIncome), comision: Number(de(a.id).commissionAmount) }).toEqual({ bruto: 160, comision: 64 })
    expect({ bruto: Number(de(b.id).grossIncome), comision: Number(de(b.id).commissionAmount) }).toEqual({ bruto: 200, comision: 100 })
  })

  test("TCN-PE-CRE-GER-022 — el detalle lista cada recibo con monto, devolución, tasa y comisión (CA6)", async () => {
    const p = await psicologoQA(40)
    const [dia] = await diasLibres()
    const ingreso = await cobro(200, { psicologo: p.id, paidAt: enLima(dia, "10:00") })
    await cambioAprobado(ingreso.id, "REFUND", { allocationId: ingreso.asignacionId, requestedAmount: 50 })
    const r = await get("admin", `${BASE}/report/details`, { psychologistId: p.id, from: iso(dia), to: iso(sumarDias(dia, 1)) })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.data).toHaveLength(1)
    const fila = r.body.data[0]
    expect({ cobrado: Number(fila.collectedAmount), devuelto: Number(fila.refundedAmount), comision: Number(fila.commissionAmount) }).toEqual({
      cobrado: 200,
      devuelto: 50,
      comision: 60,
    })
    expect(JSON.stringify(fila), "muestra la tasa aplicada").toMatch(/"percentage":"40(\.00)?"/)
  })
})
