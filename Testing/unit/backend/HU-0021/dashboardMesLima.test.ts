import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

/**
 * Catálogo de Pruebas — HU-0021 · Módulo A: el "mes actual" del tablero se calcula en hora de Lima.
 * El servidor de producción corre en UTC: se simula con TZ=UTC y la hora 20:00 de Lima del 30/11
 * (= 01:00 UTC del 01/12). El mes que se debe contar es noviembre de Lima.
 */
const db = vi.hoisted(() => ({ appointment: { findMany: vi.fn(async () => []), count: vi.fn(async () => 0) } }))
vi.mock("@back/lib/prisma", () => ({ default: db }))

import { getTotalHoursThisMonthService } from "@back/features/dashboard/service"

describe("HU-0021 — Mes actual en hora de Lima (A)", () => {
  const tzOriginal = process.env.TZ
  beforeEach(() => {
    process.env.TZ = "UTC"
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-01T01:00:00Z"))
  })
  afterEach(() => {
    vi.useRealTimers()
    process.env.TZ = tzOriginal
  })

  it("TCN-PE-DSH-GER-007 — a las 20:00 de Lima del último día, las horas del mes son las de ese mes de Lima", async () => {
    await getTotalHoursThisMonthService()
    const where = (db.appointment.findMany.mock.calls.at(-1) as unknown as [{ where: { startDate: { gte: Date; lte: Date } } }])[0].where
    expect(where.startDate.gte.toISOString(), "inicio del mes consultado").toBe("2026-11-01T05:00:00.000Z")
  })
})
