import { describe, it, expect } from "vitest"
import { createNotificationSchema } from "@back/features/notifications/schema"

/**
 * Catálogo de Pruebas — HU-0006 (CA2 — Notificación Visual Destacada)
 * Validación del esquema de creación de notificación.
 * TCN-PE-EVT-ADM-016 a TCN-PE-EVT-ADM-020
 */
const validBody = {
  title: "Horario ocupado",
  message: "El bloque acaba de ser reservado",
  type: "APPOINTMENT_CONFLICT",
  userId: "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
}

const parse = (body: Record<string, unknown>) => createNotificationSchema.safeParse({ body })

describe("createNotificationSchema", () => {
  it("TCN-PE-EVT-ADM-016 — válido: body completo", () => {
    expect(parse(validBody).success).toBe(true)
  })

  it("TCN-PE-EVT-ADM-017 — válido: type es opcional", () => {
    const { type, ...withoutType } = validBody
    void type
    expect(createNotificationSchema.safeParse({ body: withoutType }).success).toBe(true)
  })

  it("TCN-PE-EVT-ADM-018 — inválido: título vacío", () => {
    expect(parse({ ...validBody, title: "" }).success).toBe(false)
  })

  it("TCN-PE-EVT-ADM-019 — inválido: mensaje vacío", () => {
    expect(parse({ ...validBody, message: "" }).success).toBe(false)
  })

  it("TCN-PE-EVT-ADM-020 — inválido: userId no es UUID", () => {
    expect(parse({ ...validBody, userId: "123" }).success).toBe(false)
  })
})
