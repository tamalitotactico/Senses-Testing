import { describe, it, expect } from "vitest"
import { evaluateAttendanceDay } from "@back/features/attendance/evaluation"

/**
 * Catálogo de Pruebas — HU-0026 (Asistencia del personal — Marcaje)
 * Módulo D (unitario): evaluación de un día — función pura `evaluateAttendanceDay`.
 * Política por defecto: tardanza 10 min, salida anticipada 5 min. Horario 09:00–18:00 de Lima.
 */
const DIA = "2026-11-16"
const POLICY = { lateToleranceMinutes: 10, earlyLeaveToleranceMinutes: 5 }
const HORARIO = [{ startTime: "09:00", endTime: "18:00" }]
const lima = (hhmmss: string) => new Date(`${DIA}T${hhmmss}-05:00`)
const evaluar = (marcas: [("IN" | "OUT"), string][], opts: { leaves?: { id: string; startDate: Date; endDate: Date }[]; closed?: boolean } = {}) =>
  evaluateAttendanceDay(DIA, marcas.map(([type, t]) => ({ type, punchedAt: lima(t) })), HORARIO, opts.leaves ?? [], POLICY, false, opts.closed ?? true)

describe("HU-0026 — Evaluación del día (D)", () => {
  it("TCN-PE-ASI-RRH-031 — entrar a las 09:10:00 es puntual (límite de la tolerancia) (CA4)", () => {
    const r = evaluar([["IN", "09:10:00"], ["OUT", "18:00:00"]])
    expect(r.status).toBe("PUNTUAL")
    expect(r.lateMinutes).toBe(0)
  })

  it("TCN-PE-ASI-RRH-032 — entrar a las 09:11 es tardanza y cuenta 11 minutos desde la hora programada (CA4)", () => {
    const r = evaluar([["IN", "09:11:00"], ["OUT", "18:00:00"]])
    expect(r.status).toBe("TARDANZA")
    expect(r.lateMinutes).toBe(11)
  })

  it("TCN-PE-ASI-RRH-033 — salir a las 17:54 es salida anticipada (CA4)", () => {
    const r = evaluar([["IN", "09:00:00"], ["OUT", "17:54:00"]])
    expect(r.status).toBe("SALIDA_ANTICIPADA")
    expect(r.earlyLeaveMinutes).toBe(6)
  })

  it("TCN-PE-ASI-RRH-034 — salir a las 17:55 está dentro de la tolerancia (CA4)", () => {
    const r = evaluar([["IN", "09:00:00"], ["OUT", "17:55:00"]])
    expect(r.status).toBe("PUNTUAL")
    expect(r.earlyLeaveMinutes).toBe(0)
  })

  it("TCN-PE-ASI-RRH-035 — un día cerrado sin marcajes es AUSENTE (CA4)", () => {
    expect(evaluar([]).status).toBe("AUSENTE")
    expect(evaluar([], { closed: false }).status, "antes del cierre").toBe("PENDIENTE")
  })

  it("TCN-PE-ASI-RRH-036 — un día cerrado con solo entrada es INCOMPLETO (CA4)", () => {
    expect(evaluar([["IN", "09:00:00"]]).status).toBe("INCOMPLETO")
  })

  it("TCN-PE-ASI-RRH-037 — un permiso que cubre la jornada da PERMISO (CA4)", () => {
    const leave = { id: "l1", startDate: lima("00:00:00"), endDate: lima("23:59:00") }
    const r = evaluar([], { leaves: [leave] })
    expect(r.status).toBe("PERMISO")
    expect(r.leaveId).toBe("l1")
  })
})
