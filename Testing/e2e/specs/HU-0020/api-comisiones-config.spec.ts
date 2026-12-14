import { test, expect } from "@playwright/test"
import { apiAs } from "../../support/api"
import { sql } from "../../support/db"
import { userIdByEmail } from "../../support/data"
import { finDeMesLibre,
  PREFIJO_FIN,
  cambioAprobado,
  citaFacturable,
  cobro,
  diasLibres,
  enLima,
  limpiarFinanzas,
  pacienteFin,
  psicologoQA,
  sumarDias,
} from "../../support/finanzas"
import type { RoleKey } from "../../fixtures/users"

/**
 * Catálogo de Pruebas — HU-0020 (Comisión configurable por psicólogo) · tasas y cálculo por API.
 * Cada caso usa su propio psicólogo QA y días del pasado sin otros movimientos: el reporte filtrado
 * por ese psicólogo y ese período contiene exactamente lo sembrado. Datos QA-E2E-FIN.
 */
test.afterAll(limpiarFinanzas)
test.setTimeout(180_000)

const BASE = "/api/v1/accounting/commissions"
const iso = (dia: string, hora = "00:00") => new Date(`${dia}T${hora}:00-05:00`).toISOString()
const ANTIGUA = "2015-01-01T05:00:00.000Z"

async function pedir(role: RoleKey, method: "get" | "post", path: string, data?: unknown, params?: Record<string, string>) {
  const api = await apiAs(role)
  const r = await api[method](path, { data, params } as never)
  const body = await r.json().catch(() => null)
  await api.dispose()
  return { status: r.status(), body, mensaje: String(body?.message ?? "") }
}
const tasa = (psicologo: string, percentage: number, validFrom?: string) => pedir("admin", "post", `${BASE}/rates`, { psychologistId: psicologo, percentage, ...(validFrom ? { validFrom } : {}) })

/** Fila del reporte del psicólogo en [desde, hastaExclusivo) de Lima, como números. */
async function fila(psicologo: string, desde: string, hastaExcl: string) {
  const r = await pedir("admin", "get", `${BASE}/report`, undefined, { from: iso(desde), to: iso(hastaExcl), psychologistId: psicologo, take: "100" })
  expect(r.status, r.mensaje).toBe(200)
  const f = (r.body.data as Record<string, unknown>[]).find((x) => (x.psychologist as { id: string }).id === psicologo)
  return f
    ? { bruto: Number(f.grossIncome), comision: Number(f.commissionAmount ?? f.knownCommissionAmount), margen: Number(f.clinicNetAmount ?? f.knownClinicNetAmount), citas: Number(f.paidAppointmentsCount), estado: f.calculationStatus as string }
    : null
}

/** Abono a una cita ya facturada (para varios pagos sobre la misma cita). */
async function abonar(paciente: { id: string; dni: string }, citaId: string, monto: number, paidAt: string) {
  const r = await pedir("cashier", "post", "/api/v1/accounting/incomes", {
    patientId: paciente.id, totalAmount: monto, paymentMethod: "CASH", paidAt,
    clientName: `${PREFIJO_FIN} Cliente`, clientDocument: paciente.dni, clientPhone: "987654321",
    allocations: [{ appointmentId: citaId, amount: monto }],
  })
  expect([200, 201], r.mensaje).toContain(r.status)
  return r.body.id ?? r.body.data?.id
}

test.describe("HU-0020 — Configuración de la tasa", () => {
  test("CPF-HU20-COM-001 — un psicólogo con cobros y sin tasa aparece con aviso de tasa pendiente (CA2)", async () => {
    const p = await psicologoQA()
    const [d] = await diasLibres()
    await cobro(100, { psicologo: p.id, paidAt: enLima(d, "10:00") })
    const r = await pedir("admin", "get", `${BASE}/report`, undefined, { from: iso(d), to: iso(sumarDias(d, 1)), psychologistId: p.id })
    expect(r.body.summary.calculationStatus).toBe("MISSING_COMMISSION_RATE")
    expect((r.body.warnings as unknown[]).length).toBeGreaterThan(0)
  })

  test("CPF-HU20-COM-006 / CPF-HU20-COM-008 / CPF-HU20-COM-009 / CPF-HU20-COM-014 — tasas de 0, 99 y 100 se aceptan; -1 y 101 no (CA1)", async () => {
    for (const [pct, esperado] of [[0, 201], [99, 201], [100, 201], [-1, 400], [101, 400]] as const) {
      const p = await psicologoQA()
      expect((await tasa(p.id, pct)).status, `tasa ${pct}`).toBe(esperado)
    }
  })

  test("CPF-HU20-COM-007 — una tasa nueva reemplaza a la vigente y cierra su vigencia (CA1)", async () => {
    const p = await psicologoQA()
    await tasa(p.id, 40, ANTIGUA)
    const nueva = new Date(Date.now() + 60_000).toISOString()
    expect((await tasa(p.id, 50, nueva)).status).toBe(201)
    const filas = await sql<{ percentage: string; validTo: Date | null }>(`SELECT percentage, "validTo" FROM "PsychologistCommissionRate" WHERE "psychologistId" = $1 ORDER BY "validFrom"`, [p.id])
    expect(filas.map((f) => Number(f.percentage))).toEqual([40, 50])
    expect(filas[0].validTo, "la tasa anterior queda con fecha de fin").not.toBeNull()
    expect(filas[1].validTo).toBeNull()
  })

  test("CPF-HU20-COM-010 — una vigencia igual o anterior a la tasa activa se rechaza (CA1)", async () => {
    const p = await psicologoQA()
    const hoy = new Date().toISOString()
    await tasa(p.id, 30, hoy)
    const r = await tasa(p.id, 40, hoy)
    expect(r.status).toBe(400)
    expect(r.mensaje).toContain("no puede ser anterior o igual")
  })

  test("CPF-HU20-COM-011 / CPF-HU20-COM-012 — RR. HH. y Caja no modifican tasas (CA1)", async () => {
    const p = await psicologoQA()
    expect((await pedir("hr", "post", `${BASE}/rates`, { psychologistId: p.id, percentage: 30 })).status).toBe(403)
    expect((await pedir("cashier", "post", `${BASE}/rates`, { psychologistId: p.id, percentage: 30 })).status).toBe(403)
    expect(await sql(`SELECT 1 FROM "PsychologistCommissionRate" WHERE "psychologistId" = $1`, [p.id])).toHaveLength(0)
  })

  test("CPF-HU20-COM-013 — a un usuario que no es psicólogo no se le configura tasa (CA1)", async () => {
    const r = await tasa(await userIdByEmail("cashier@gmail.com"), 30)
    expect(r.status).toBe(400)
  })
})

test.describe("HU-0020 — Cálculo de la comisión", () => {
  test("CPF-HU20-COM-015 — una cita facturada sin cobro no genera comisión (CA2)", async () => {
    const p = await psicologoQA(10, ANTIGUA)
    const [d] = await diasLibres()
    const pac = await pacienteFin()
    await citaFacturable(pac.id, 100, { psicologo: p.id, inicio: enLima(d, "10:00") })
    expect(await fila(p.id, d, sumarDias(d, 1))).toBeNull()
  })

  test("CPF-HU20-COM-016 — cobro de S/ 100 al 10 %: 100 / 10 / 90 (CA2, CA3)", async () => {
    const p = await psicologoQA(10, ANTIGUA)
    const [d] = await diasLibres()
    await cobro(100, { psicologo: p.id, paidAt: enLima(d, "10:00") })
    expect(await fila(p.id, d, sumarDias(d, 1))).toMatchObject({ bruto: 100, comision: 10, margen: 90, citas: 1 })
  })

  test("CPF-HU20-COM-017 — cambio de 25 % a 1 % entre dos cobros: 200 / 26 / 174 (CA2, CA3)", async () => {
    const p = await psicologoQA(25, ANTIGUA)
    const [d1, , d3] = await diasLibres(3)
    expect((await tasa(p.id, 1, iso(sumarDias(d1, 1)))).status).toBe(201)
    await cobro(100, { psicologo: p.id, paidAt: enLima(d1, "10:00") })
    await cobro(100, { psicologo: p.id, paidAt: enLima(d3, "10:00") })
    expect(await fila(p.id, d1, sumarDias(d3, 1))).toMatchObject({ bruto: 200, comision: 26, margen: 174, citas: 2 })
  })

  test("CPF-HU20-COM-018 — corrección de S/ 900 a S/ 100: pendiente 900/225; aprobada 100/25 (CA2)", async () => {
    const p = await psicologoQA(25, ANTIGUA)
    const [d] = await diasLibres()
    const ingreso = await cobro(900, { psicologo: p.id, paidAt: enLima(d, "10:00") })
    await cambioAprobado(ingreso.id, "CORRECTION", {}, undefined, false)
    expect(await fila(p.id, d, sumarDias(d, 1)), "con la corrección pendiente").toMatchObject({ bruto: 900, comision: 225 })
    const [sol] = await sql<{ id: string }>(`SELECT id FROM "ReceiptChangeRequest" WHERE "incomeId" = $1`, [ingreso.id])
    const api = await apiAs("admin")
    const rev = await api.put(`/api/v1/accounting/income-change-requests/${sol.id}/review`, {
      data: { status: "APPROVED", replacement: { totalAmount: 100, paymentMethod: "CASH", allocations: [{ appointmentId: ingreso.citaId, amount: 100 }] } },
    })
    await api.dispose()
    expect(rev.status()).toBe(200)
    expect(await fila(p.id, d, sumarDias(d, 1)), "tras aprobar").toMatchObject({ bruto: 100, comision: 25, margen: 75 })
  })

  test("CPF-HU20-COM-019 / CPF-HU20-COM-020 — la corrección aprobada después de cambiar la tasa conserva la fecha y la tasa original (CA2)", async () => {
    const p = await psicologoQA(25, ANTIGUA)
    const [d] = await diasLibres()
    const ingreso = await cobro(900, { psicologo: p.id, paidAt: enLima(d, "10:00") })
    await tasa(p.id, 1, new Date(Date.now() + 1000).toISOString())
    await cambioAprobado(ingreso.id, "CORRECTION", {}, { totalAmount: 100, paymentMethod: "CASH", allocations: [{ appointmentId: ingreso.citaId, amount: 100 }] })
    expect(await fila(p.id, d, sumarDias(d, 1))).toMatchObject({ bruto: 100, comision: 25, margen: 75 })
    expect(await fila(p.id, sumarDias(d, 1), sumarDias(d, 40)), "el reemplazo no cae en otro período").toBeNull()
  })

  test("CPF-HU20-COM-021 — anulación pendiente y luego rechazada: el cobro sigue contando (CA2)", async () => {
    const p = await psicologoQA(25, ANTIGUA)
    const [d] = await diasLibres()
    const ingreso = await cobro(100, { psicologo: p.id, paidAt: enLima(d, "10:00") })
    await cambioAprobado(ingreso.id, "CANCELLATION", {}, undefined, false)
    const [sol] = await sql<{ id: string }>(`SELECT id FROM "ReceiptChangeRequest" WHERE "incomeId" = $1`, [ingreso.id])
    const api = await apiAs("admin")
    await api.put(`/api/v1/accounting/income-change-requests/${sol.id}/review`, { data: { status: "REJECTED" } })
    await api.dispose()
    expect(await fila(p.id, d, sumarDias(d, 1))).toMatchObject({ bruto: 100, comision: 25, margen: 75 })
    expect((await sql<{ status: string }>(`SELECT status FROM "AccountingIncome" WHERE id = $1`, [ingreso.id]))[0].status).toBe("ISSUED")
  })

  test("CPF-HU20-COM-022 — anulación aprobada deja el aporte en cero y conserva el ingreso anulado (CA2)", async () => {
    const p = await psicologoQA(25, ANTIGUA)
    const [d] = await diasLibres()
    const ingreso = await cobro(100, { psicologo: p.id, paidAt: enLima(d, "10:00") })
    await cambioAprobado(ingreso.id, "CANCELLATION")
    const f = await fila(p.id, d, sumarDias(d, 1))
    expect(f === null || (f.bruto === 0 && f.comision === 0)).toBe(true)
    expect((await sql<{ status: string }>(`SELECT status FROM "AccountingIncome" WHERE id = $1`, [ingreso.id]))[0].status).toBe("CANCELED")
  })

  test("CPF-HU20-COM-023 — devolución parcial de S/ 40: 60 / 15 / 45 y la boleta sigue en S/ 100 (CA2)", async () => {
    const p = await psicologoQA(25, ANTIGUA)
    const [d] = await diasLibres()
    const ingreso = await cobro(100, { psicologo: p.id, paidAt: enLima(d, "10:00") })
    await cambioAprobado(ingreso.id, "REFUND", { allocationId: ingreso.asignacionId, requestedAmount: 40 })
    expect(await fila(p.id, d, sumarDias(d, 1))).toMatchObject({ bruto: 60, comision: 15, margen: 45 })
    expect((await sql<{ totalAmount: string }>(`SELECT "totalAmount" FROM "AccountingIncome" WHERE id = $1`, [ingreso.id]))[0].totalAmount).toBe("100.00")
  })

  test("CPF-HU20-COM-024 — dos abonos de una misma cita con tasas distintas: 200 / 26 / 174 y 1 cita (CA2)", async () => {
    const p = await psicologoQA(25, ANTIGUA)
    const [d1, , d3] = await diasLibres(3)
    await tasa(p.id, 1, iso(sumarDias(d1, 1)))
    const pac = await pacienteFin()
    const cita = await citaFacturable(pac.id, 200, { psicologo: p.id })
    await abonar(pac, cita, 100, enLima(d1, "10:00"))
    await abonar(pac, cita, 100, enLima(d3, "10:00"))
    expect(await fila(p.id, d1, sumarDias(d3, 1))).toMatchObject({ bruto: 200, comision: 26, margen: 174, citas: 1 })
  })

  test("CPF-HU20-COM-025 — con una tasa programada para mañana, los cobros de hoy usan la vigente (CA2)", async () => {
    const p = await psicologoQA(25, ANTIGUA)
    const manana = new Date(Date.now() + 86400000).toISOString()
    await tasa(p.id, 1, manana)
    const ingreso = await cobro(100, { psicologo: p.id })
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date())
    expect(await fila(p.id, hoy, sumarDias(hoy, 1))).toMatchObject({ bruto: 100, comision: 25, margen: 75 })
    expect(ingreso.id).toBeTruthy()
  })

  test("CPF-HU20-COM-026 — un cobro sin tasa no saca al profesional del reporte (CA2)", async () => {
    const p = await psicologoQA()
    const [d1, d2] = await diasLibres(2)
    await cobro(100, { psicologo: p.id, paidAt: enLima(d1, "10:00") })
    await tasa(p.id, 10, iso(d2))
    await cobro(100, { psicologo: p.id, paidAt: enLima(d2, "10:00") })
    const f = await fila(p.id, d1, sumarDias(d2, 1))
    expect(f, "el profesional desaparece del reporte").not.toBeNull()
    expect(f!.bruto).toBe(200)
    expect(f!.comision).toBe(10)
  })

  test("CPF-HU20-COM-027 — los límites del día son los de Lima (00:00 y 23:59) (CA2)", async () => {
    const p = await psicologoQA(10, ANTIGUA)
    const [d, d2] = await diasLibres(2)
    await cobro(100, { psicologo: p.id, paidAt: enLima(d, "00:00") })
    await cobro(100, { psicologo: p.id, paidAt: enLima(d, "23:59") })
    await cobro(100, { psicologo: p.id, paidAt: enLima(d2, "00:00") })
    expect(await fila(p.id, d, sumarDias(d, 1))).toMatchObject({ bruto: 200, comision: 20 })
  })

  test("CPF-HU20-COM-028 — fin de mes: 31 a las 23:59 entra y el 1 a las 00:00 no (CA2)", async () => {
    const p = await psicologoQA(10, ANTIGUA)
    const fin = await finDeMesLibre()
    await cobro(100, { psicologo: p.id, paidAt: enLima(fin, "23:59") })
    await cobro(100, { psicologo: p.id, paidAt: enLima(sumarDias(fin, 1), "00:00") })
    const inicioMes = `${fin.slice(0, 8)}01`
    expect(await fila(p.id, inicioMes, sumarDias(fin, 1))).toMatchObject({ bruto: 100, comision: 10 })
  })

  test("CPF-HU20-COM-031 / CPF-HU20-COM-032 — 101 abonos de S/ 1 entran todos con redondeo por cobro (CA2)", async () => {
    const p = await psicologoQA(10, ANTIGUA)
    const [d] = await diasLibres()
    const pac = await pacienteFin()
    const cita = await citaFacturable(pac.id, 101, { psicologo: p.id })
    for (let i = 0; i < 101; i++) await abonar(pac, cita, 1, enLima(d, `${String(8 + Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`))
    expect(await fila(p.id, d, sumarDias(d, 1))).toMatchObject({ bruto: 101, comision: 10.1, margen: 90.9, citas: 1 })
  })

  test("CPF-HU20-COM-034 — el detalle por profesional pagina sin duplicados (CA3)", async () => {
    const p = await psicologoQA(10, ANTIGUA)
    const [d] = await diasLibres()
    for (let i = 0; i < 12; i++) await cobro(10, { psicologo: p.id, paidAt: enLima(d, `${String(8 + i).padStart(2, "0")}:00`) })
    const pagina = async (n: number) =>
      (await pedir("admin", "get", `${BASE}/report/details`, undefined, { psychologistId: p.id, from: iso(d), to: iso(sumarDias(d, 1)), page: String(n), take: "10" })).body
    const [a, b] = [await pagina(1), await pagina(2)]
    const ids = [...a.data, ...b.data].map((x: { appointmentId?: string; id?: string }) => x.appointmentId ?? x.id)
    expect(ids).toHaveLength(12)
    expect(new Set(ids).size).toBe(12)
  })
})
