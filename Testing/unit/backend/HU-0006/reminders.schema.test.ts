import { describe, it, expect } from "vitest"
import { createReminderSchema } from "@back/features/reminders/schema"

/**
 * Catálogo de Pruebas — HU-0006 (CA2 — Notificación Visual Destacada)
 * Validación del esquema Zod de creación de recordatorio institucional.
 * TCN-PE-EVT-ADM-001 a TCN-PE-EVT-ADM-008
 */

const validBody = {
  title: "Reunión Mensual de Casos Clínicos",
  type: "MEETING",
  eventDate: "2030-01-15T10:00:00.000Z",
  recipientIds: ["6ba7b810-9dad-11d1-80b4-00c04fd430c8"],
}

const parse = (body: Record<string, unknown>) =>
  createReminderSchema.safeParse({ body })

describe("createReminderSchema — HU-0006 CA2 (Recordatorios Institucionales)", () => {
  it("TCN-PE-EVT-ADM-001 — válido: body completo con todos los campos", () => {
    expect(parse({ ...validBody, description: "Descripción del evento" }).success).toBe(true)
  })

  it("TCN-PE-EVT-ADM-002 — válido: description es opcional", () => {
    expect(parse(validBody).success).toBe(true)
  })

  it("TCN-PE-EVT-ADM-003 — inválido: título vacío", () => {
    expect(parse({ ...validBody, title: "" }).success).toBe(false)
  })

  it("TCN-PE-EVT-ADM-004 — inválido: type fuera del enum (ej. 'BIRTHDAY')", () => {
    expect(parse({ ...validBody, type: "BIRTHDAY" }).success).toBe(false)
  })

  it("TCN-PE-EVT-ADM-005 — inválido: eventDate con valor no parseable como fecha", () => {
    expect(parse({ ...validBody, eventDate: "no-es-fecha" }).success).toBe(false)
  })

  it("TCN-PE-EVT-ADM-006 — inválido: recipientIds vacío (mínimo 1 destinatario)", () => {
    expect(parse({ ...validBody, recipientIds: [] }).success).toBe(false)
  })

  it("TCN-PE-EVT-ADM-007 — inválido: recipientId no es UUID", () => {
    expect(parse({ ...validBody, recipientIds: ["no-es-uuid"] }).success).toBe(false)
  })

  it.each([
    ["TRAINING"],
    ["ADMINISTRATIVE"],
    ["OTHER"],
  ])("TCN-PE-EVT-ADM-008 — válido: type '%s' es aceptado por el enum", (type) => {
    expect(parse({ ...validBody, type }).success).toBe(true)
  })
})
