import { describe, it, expect } from "vitest"
import { Prisma } from "@prisma/client"
import { calculateAllocationCommission, findApplicableCommissionRate } from "@back/features/commissions/calculations"

/**
 * Catálogo de Pruebas — HU-0011 (Comisiones de psicólogos) · Módulo A: cálculo (código real del backend).
 */
const D = (v: number | string) => new Prisma.Decimal(v)
const calc = (cobrado: number, devuelto: number, tasa: number) => {
  const r = calculateAllocationCommission(D(cobrado), D(devuelto), D(tasa))
  return { efectivo: r.grossIncome.toFixed(2), comision: r.commissionAmount.toFixed(2), neto: r.clinicNetAmount.toFixed(2) }
}
const tasa = (id: string, pct: number, desde: string, hasta: string | null) => ({
  id,
  percentage: D(pct),
  validFrom: new Date(desde),
  validTo: hasta ? new Date(hasta) : null,
})

describe("HU-0011 — Cálculo de la comisión (A)", () => {
  it("TCN-PE-CRE-GER-001 — sin devolución: 40 % de 200 = 80; neto 120 (CA1, CA3)", () => {
    expect(calc(200, 0, 40)).toEqual({ efectivo: "200.00", comision: "80.00", neto: "120.00" })
  })

  it("TCN-PE-CRE-GER-002 — con devolución parcial se calcula sobre el efectivo (CA1)", () => {
    expect(calc(200, 50, 40)).toEqual({ efectivo: "150.00", comision: "60.00", neto: "90.00" })
  })

  it("TCN-PE-CRE-GER-003 — devolución total: comisión y neto en 0 (CA1)", () => {
    expect(calc(200, 200, 40)).toEqual({ efectivo: "0.00", comision: "0.00", neto: "0.00" })
  })

  it("TCN-PE-CRE-GER-004 — redondeo a 2 decimales y comisión + neto = efectivo (CA3)", () => {
    const r = calc(33.33, 0, 33.33)
    expect(r).toEqual({ efectivo: "33.33", comision: "11.11", neto: "22.22" })
    expect(Number(r.comision) + Number(r.neto)).toBeCloseTo(33.33, 2)
  })

  it("TCN-PE-CRE-GER-005 — un pago en el instante en que empieza la tasa usa esa tasa (CA2)", () => {
    const rates = [tasa("t40", 40, "2026-06-01T05:00:00Z", null)]
    expect(findApplicableCommissionRate(rates, new Date("2026-06-01T05:00:00Z"))?.id).toBe("t40")
  })

  it("TCN-PE-CRE-GER-006 — un pago en el instante en que termina la tasa usa la siguiente (CA2)", () => {
    const rates = [tasa("t40", 40, "2026-06-01T05:00:00Z", "2026-06-15T05:00:00Z"), tasa("t45", 45, "2026-06-15T05:00:00Z", null)]
    expect(findApplicableCommissionRate(rates, new Date("2026-06-15T05:00:00Z"))?.id).toBe("t45")
  })

  it("TCN-PE-CRE-GER-007 — cambio de tasa a mitad de mes: 40 % el 14 y 45 % el 16 (CA2)", () => {
    const rates = [tasa("t40", 40, "2026-06-01T05:00:00Z", "2026-06-15T05:00:00Z"), tasa("t45", 45, "2026-06-15T05:00:00Z", null)]
    expect(findApplicableCommissionRate(rates, new Date("2026-06-14T15:00:00Z"))?.id).toBe("t40")
    expect(findApplicableCommissionRate(rates, new Date("2026-06-16T15:00:00Z"))?.id).toBe("t45")
  })
})
