import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import { appointmentFormSchema } from "@/shared/interfaces/forms/AppointmentFormSchema"

/**
 * Catálogo de Pruebas — HU-0005
 * Pruebas unitarias del esquema de validación del formulario de cita.
 * Cubre: TCN-PE-CIT-ADM-003, 004, 005, 006, 007, 008, 009, 010
 *
 * Se fija la fecha del sistema a 2026-06-22 para que las pruebas de
 * "fecha no anterior a hoy" sean deterministas.
 */
const validBase = {
  patientId: "patient-1",
  date: "2026-06-22",
  startTime: "09:00",
  endTime: "10:00",
  psychologistId: "psych-1",
  officeId: "office-1",
  reason: "Evaluación inicial",
  typeId: "PARTICULAR",
}

beforeAll(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-06-22T08:00:00"))
})

afterAll(() => {
  vi.useRealTimers()
})

describe("appointmentFormSchema — caso base válido", () => {
  it("acepta un formulario completo y correcto", () => {
    expect(appointmentFormSchema.safeParse(validBase).success).toBe(true)
  })
})

describe("TCN-PE-CIT-ADM-003 — Paciente (selección)", () => {
  it("válido: paciente seleccionado", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, patientId: "patient-1" }).success).toBe(true)
  })

  it("inválido: sin paciente (vacío)", () => {
    const result = appointmentFormSchema.safeParse({ ...validBase, patientId: "" })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "patientId")).toBe(true)
    }
  })
})

describe("TCN-PE-CIT-ADM-004 — Psicólogo (selección)", () => {
  it("válido: psicólogo seleccionado", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, psychologistId: "psych-1" }).success).toBe(true)
  })

  it("inválido: sin psicólogo (vacío)", () => {
    const result = appointmentFormSchema.safeParse({ ...validBase, psychologistId: "" })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "psychologistId")).toBe(true)
    }
  })
})

describe("TCN-PE-CIT-ADM-005 — Fecha (no anterior a hoy)", () => {
  it("válido: fecha de hoy", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, date: "2026-06-22" }).success).toBe(true)
  })

  it("válido: fecha futura", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, date: "2026-12-31" }).success).toBe(true)
  })

  it("inválido: fecha pasada (ayer)", () => {
    const result = appointmentFormSchema.safeParse({ ...validBase, date: "2026-06-21" })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "date")).toBe(true)
    }
  })

  it("inválido: fecha vacía", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, date: "" }).success).toBe(false)
  })
})

describe("TCN-PE-CIT-ADM-006 — Hora de inicio", () => {
  it("válido: hora de inicio definida", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, startTime: "09:00" }).success).toBe(true)
  })

  it("inválido: hora de inicio vacía", () => {
    const result = appointmentFormSchema.safeParse({ ...validBase, startTime: "" })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "startTime")).toBe(true)
    }
  })
})

describe("TCN-PE-CIT-ADM-007 — Hora de fin (posterior a inicio)", () => {
  it("válido: fin posterior a inicio", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, startTime: "09:00", endTime: "10:00" }).success).toBe(true)
  })

  it("inválido: fin anterior a inicio", () => {
    const result = appointmentFormSchema.safeParse({ ...validBase, startTime: "09:00", endTime: "08:30" })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "endTime")).toBe(true)
    }
  })

  it("inválido (límite BVA): fin igual a inicio", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, startTime: "09:00", endTime: "09:00" }).success).toBe(false)
  })

  it("inválido: hora de fin vacía", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, endTime: "" }).success).toBe(false)
  })
})

describe("TCN-PE-CIT-ADM-008 — Consultorio (officeId requerido)", () => {
  it("válido: oficina asignada", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, officeId: "office-1" }).success).toBe(true)
  })

  it("inválido: sin oficina (no hay coincidencia de horario)", () => {
    const result = appointmentFormSchema.safeParse({ ...validBase, officeId: "" })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "officeId")).toBe(true)
    }
  })
})

describe("TCN-PE-CIT-ADM-009 — Motivo (reason)", () => {
  it("válido: motivo con texto", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, reason: "Evaluación inicial" }).success).toBe(true)
  })

  it("inválido: motivo vacío", () => {
    const result = appointmentFormSchema.safeParse({ ...validBase, reason: "" })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "reason")).toBe(true)
    }
  })
})

describe("TCN-PE-CIT-ADM-010 — Tipo de cita (type)", () => {
  it("válido: PARTICULAR", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, typeId: "PARTICULAR" }).success).toBe(true)
  })

  it("válido: SOCIAL", () => {
    expect(appointmentFormSchema.safeParse({ ...validBase, typeId: "SOCIAL" }).success).toBe(true)
  })

  it("inválido: tipo vacío", () => {
    const result = appointmentFormSchema.safeParse({ ...validBase, typeId: "" })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "typeId")).toBe(true)
    }
  })
})
