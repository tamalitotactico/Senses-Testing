import { test, expect } from "@playwright/test"
import { apiAs, bodyOf } from "../../../support/api"
import { createPatient, type CreatedPatient } from "../../../support/data"
import { activeOfficeId, defecto, freeSlot, isoDays, psychologistId, reproduce, expectRejected } from "../../../support/hallazgos"

/**
 * Catálogo de Defectos — Admin y Admisión · Módulo: Citas (Admisión) · API
 * Reglas de negocio que la API de citas debe hacer cumplir aunque la pantalla las evite:
 * la creación EN LOTE ya las valida (normalizeBulkSlots); la creación individual y la edición no.
 */
let patient: CreatedPatient
let psychologist: string
let office: string

test.beforeAll(async () => {
  patient = await createPatient()
  psychologist = await psychologistId()
  office = await activeOfficeId()
})

const body = (startDate: string, endDate: string, extra: Record<string, unknown> = {}) => ({
  reason: "QA búsqueda de errores",
  officeId: office,
  psychologistId: psychologist,
  patientId: patient.id,
  startDate,
  endDate,
  ...extra,
})

test.describe("Admisión — Citas (API)", () => {
  test("BUG-ADS-001 — no se puede registrar una cita en una fecha pasada", async () => {
    reproduce("BUG-ADS-001", "POST /appointments acepta una fecha pasada")
    const api = await apiAs("admission")
    // Bloque pasado libre (entre 30 y 330 días atrás): así un 409 por conflicto no oculta el defecto.
    const slot = await freeSlot(psychologist, office, -330, 300)

    await test.step(`1. Admisión registra una cita para hace ${-slot.days} días`, async () => {
      const response = await api.post("/api/v1/appointments", { data: body(slot.start, slot.end) })
      expectRejected("BUG-ADS-001", response.status(), `respondió ${response.status()}${response.status() === 201 ? ": la cita pasada se creó" : ""}`)
    })
  })

  test("BUG-ADS-002 — la cita debe terminar después de iniciar", async () => {
    reproduce("BUG-ADS-002", "POST /appointments acepta fin anterior o igual al inicio")
    const api = await apiAs("admission")
    const slot = await freeSlot(psychologist, office)

    await test.step("1. Registrar una cita que termina 1 hora ANTES de iniciar", async () => {
      const response = await api.post("/api/v1/appointments", { data: body(slot.end, slot.start) })
      expectRejected("BUG-ADS-002", response.status(), `fin < inicio respondió ${response.status()}`)
    })
    await test.step("2. Registrar una cita de duración cero (inicio = fin)", async () => {
      const response = await api.post("/api/v1/appointments", { data: body(slot.start, slot.start) })
      expectRejected("BUG-ADS-002", response.status(), `duración 0 respondió ${response.status()}`)
    })
  })

  test("BUG-ADS-003 — editar una cita no puede dejar el fin antes del inicio", async () => {
    reproduce("BUG-ADS-003", "PUT /appointments/:id acepta fin anterior al inicio")
    const api = await apiAs("admission")
    const slot = await freeSlot(psychologist, office)

    const created = await test.step("1. Registrar una cita válida de 1 hora", async () => {
      const response = await api.post("/api/v1/appointments", { data: body(slot.start, slot.end) })
      expect(response.status()).toBe(201)
      return bodyOf(response)
    })
    await test.step("2. Editarla con hora de fin 2 horas antes del inicio", async () => {
      const response = await api.put(`/api/v1/appointments/${created.id}`, {
        data: { startDate: isoDays(slot.days, slot.hour + 2), endDate: isoDays(slot.days, slot.hour) },
      })
      expectRejected("BUG-ADS-003", response.status(), `la edición respondió ${response.status()}`)
    })
  })

  test("BUG-ADS-004 — una cita nueva no puede nacer como 'Realizada' (DONE)", async () => {
    reproduce("BUG-ADS-004", "POST /appointments acepta status DONE en una cita futura")
    const api = await apiAs("admission")
    const slot = await freeSlot(psychologist, office)

    await test.step("1. Registrar una cita futura enviando status = DONE", async () => {
      const response = await api.post("/api/v1/appointments", { data: body(slot.start, slot.end, { status: "DONE" }) })
      const created = await bodyOf(response)
      expect(
        response.status() === 400 || created.status === "PENDING",
        defecto("BUG-ADS-004", `respondió ${response.status()} con status ${created.status}`)
      ).toBe(true)
    })
  })

  test("BUG-ADS-005 — reactivar una cita cancelada no puede generar doble reserva", async () => {
    reproduce("BUG-ADS-005", "PUT /appointments/status/:id reactiva sin revisar conflictos")
    const api = await apiAs("admission")
    const slot = await freeSlot(psychologist, office)

    const first = await test.step("1. Registrar la cita A (psicólogo y consultorio en el bloque X)", async () => {
      const response = await api.post("/api/v1/appointments", { data: body(slot.start, slot.end) })
      expect(response.status()).toBe(201)
      return bodyOf(response)
    })
    await test.step("2. Cancelar la cita A", async () => {
      const response = await api.put(`/api/v1/appointments/status/${first.id}`, { data: { status: "CANCELED" } })
      expect(response.status()).toBe(200)
    })
    await test.step("3. Registrar la cita B en el mismo bloque X (ya está libre)", async () => {
      const response = await api.post("/api/v1/appointments", { data: body(slot.start, slot.end) })
      expect(response.status()).toBe(201)
    })
    await test.step("4. Volver a poner la cita A en PENDING", async () => {
      const response = await api.put(`/api/v1/appointments/status/${first.id}`, { data: { status: "PENDING" } })
      expect(
        response.status(),
        defecto("BUG-ADS-005", `respondió ${response.status()}: A y B quedan activas en el mismo horario, psicólogo y consultorio`)
      ).toBe(409)
    })
  })
})
