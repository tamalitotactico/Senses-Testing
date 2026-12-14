import { describe, it, expect } from "vitest"
import { createAppointmentSchema } from "@back/features/appointment/schema"

/**
 * Catálogo de Pruebas — HU-0005
 * Validación del esquema Zod del endpoint de creación de cita (backend).
 * Cubre: TCN-PE-CIT-ADM-011 (ISO datetime), 012 (UUIDs), 013 (enums).
 */
const validBody = {
  startDate: "2030-01-01T09:00:00.000Z",
  endDate: "2030-01-01T10:00:00.000Z",
  reason: "Consulta inicial",
  officeId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
  psychologistId: "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
  patientId: "6ba7b811-9dad-11d1-80b4-00c04fd430c8",
  type: "PARTICULAR",
}

const parse = (body: Record<string, unknown>) => createAppointmentSchema.safeParse({ body })

describe("createAppointmentSchema — caso base válido", () => {
  it("acepta un body completo y correcto", () => {
    expect(parse(validBody).success).toBe(true)
  })

  it("TCN-PE-CIT-ADM-020 — aplica defaults: status=PENDING y type=PARTICULAR cuando se omiten", () => {
    const { type, ...withoutType } = validBody
    void type
    const result = createAppointmentSchema.safeParse({ body: withoutType })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.body.status).toBe("PENDING")
      expect(result.data.body.type).toBe("PARTICULAR")
    }
  })
})

describe("TCN-PE-CIT-ADM-011 — startDate / endDate (ISO datetime)", () => {
  it("válido: ISO 8601 con zona Z", () => {
    expect(parse(validBody).success).toBe(true)
  })

  it("inválido: fecha en formato no ISO", () => {
    expect(parse({ ...validBody, startDate: "22/06/2026" }).success).toBe(false)
  })

  it("inválido: solo hora sin fecha", () => {
    expect(parse({ ...validBody, endDate: "14:00" }).success).toBe(false)
  })
})

describe("TCN-PE-CIT-ADM-012 — IDs deben ser UUID", () => {
  it("inválido: officeId no es UUID", () => {
    expect(parse({ ...validBody, officeId: "123" }).success).toBe(false)
  })

  it("inválido: psychologistId no es UUID", () => {
    expect(parse({ ...validBody, psychologistId: "abc" }).success).toBe(false)
  })

  it("inválido: patientId no es UUID", () => {
    expect(parse({ ...validBody, patientId: "not-a-uuid" }).success).toBe(false)
  })
})

describe("TCN-PE-CIT-ADM-013 — Enums status / type", () => {
  it("TCN-PE-CIT-ADM-021 — válido: type SOCIAL", () => {
    expect(parse({ ...validBody, type: "SOCIAL" }).success).toBe(true)
  })

  it("TCN-PE-CIT-ADM-022 — inválido: type fuera del enum", () => {
    expect(parse({ ...validBody, type: "URGENTE" }).success).toBe(false)
  })

  it("TCN-PE-CIT-ADM-023 — inválido: status fuera del enum", () => {
    expect(parse({ ...validBody, status: "ACTIVO" }).success).toBe(false)
  })
})

describe("reason — requerido", () => {
  it("TCN-PE-CIT-ADM-024 / TCN-PE-CIT-ADM-025 — inválido: reason vacío", () => {
    expect(parse({ ...validBody, reason: "" }).success).toBe(false)
  })
})
