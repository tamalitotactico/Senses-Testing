import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { balance, cambioAprobado, cobro, diasLibres, egreso, enLima, limpiarFinanzas, num, sumarDias } from "../../support/finanzas"

/**
 * Catálogo de Pruebas — HU-0009 (Dashboard y flujo de fondos) · Módulos A, C y E por API.
 * Cada caso siembra sus movimientos en un día del pasado SIN otros movimientos, así el balance
 * de ese día es exactamente lo sembrado. Datos QA-E2E-FIN, borrados al terminar.
 */
test.afterAll(limpiarFinanzas)

const totales = async (dia: string) => {
  const r = await balance(dia, sumarDias(dia, 1))
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  const t = (r.body as { totals: Record<string, unknown> }).totals
  return { ingresos: num(t.effectiveIncome), egresos: num(t.approvedExpenses), saldo: num(t.availableBalance) }
}

test.describe("HU-0009 — Resumen del período (A)", () => {
  test("TCN-PE-FIN-GER-001 — saldo = ingresos − egresos aprobados (CA1)", async () => {
    const [dia] = await diasLibres()
    await cobro(500, { paidAt: enLima(dia, "10:00") })
    await egreso(120, { fecha: enLima(dia, "11:00") })
    expect(await totales(dia)).toEqual({ ingresos: 500, egresos: 120, saldo: 380 })
  })

  test("TCN-PE-FIN-GER-002 — período sin movimientos devuelve ceros, no error (CA1)", async () => {
    const [dia] = await diasLibres()
    expect(await totales(dia)).toEqual({ ingresos: 0, egresos: 0, saldo: 0 })
  })

  test("TCN-PE-FIN-GER-003 — un egreso pendiente de aprobación no resta (CA1)", async () => {
    const [dia] = await diasLibres()
    await cobro(200, { paidAt: enLima(dia, "09:00") })
    await egreso(70, { fecha: enLima(dia, "10:00"), aprobar: false })
    expect(await totales(dia)).toEqual({ ingresos: 200, egresos: 0, saldo: 200 })
  })

  test("TCN-PE-FIN-GER-004 — un recibo anulado sale de los ingresos (CA1)", async () => {
    const [dia] = await diasLibres()
    const ingreso = await cobro(200, { paidAt: enLima(dia, "09:00") })
    expect((await totales(dia)).ingresos, "antes de anular").toBe(200)
    await cambioAprobado(ingreso.id, "CANCELLATION")
    expect(await totales(dia)).toEqual({ ingresos: 0, egresos: 0, saldo: 0 })
  })

  test("TCN-PE-FIN-GER-005 — una devolución parcial descuenta solo lo devuelto (CA1)", async () => {
    const [dia] = await diasLibres()
    const ingreso = await cobro(200, { paidAt: enLima(dia, "09:00") })
    await cambioAprobado(ingreso.id, "REFUND", { allocationId: ingreso.asignacionId, requestedAmount: 50 })
    expect((await totales(dia)).ingresos).toBe(150)
  })
})

test.describe("HU-0009 — Flujo de fondos por API (C)", () => {
  test("TCN-PE-FIN-GER-012 — rango invertido en el flujo de fondos se rechaza con 400 (CA6)", async () => {
    const api = await apiAs("admin")
    const r = await api.get("/api/v1/accounting/cash-flow", { params: { startDate: "2026-06-30", endDate: "2026-06-01" } })
    const body = await r.text()
    expect(r.status(), `respondió ${r.status()} ${body.slice(0, 200)}`).toBe(400)
    await api.dispose()
  })

  test("TCN-PE-FIN-GER-013 — take muy alto se limita o se rechaza (CA6)", async () => {
    const api = await apiAs("admin")
    const r = await api.get("/api/v1/accounting/cash-flow", { params: { take: "100000" } })
    const body = await r.json().catch(() => ({}))
    const aplicado = Number(body?.meta?.take)
    expect(
      r.status() === 400 || (r.status() === 200 && aplicado <= 100),
      `respondió ${r.status()} con meta.take = ${aplicado}: no hay tope de paginación`
    ).toBe(true)
    await api.dispose()
  })
})

test.describe("HU-0009 — Permisos (E)", () => {
  test("TCN-PE-FIN-GER-019 — Caja no accede al balance de Gerencia (CA9)", async () => {
    const r = await balance(undefined, "2026-01-01", "cashier")
    expect(r.status).toBe(403)
  })

  test("TCN-PE-FIN-GER-020 — RR. HH. no accede al flujo de fondos (CA9)", async () => {
    const api = await apiAs("hr")
    expect((await api.get("/api/v1/accounting/cash-flow")).status()).toBe(403)
    await api.dispose()
  })
})
