import { describe, it, expect, vi, beforeEach } from "vitest"
import { RoleType } from "@prisma/client"

/**
 * Catálogo de Pruebas — HU-0005
 * Pruebas de la capa de servicio de citas.
 *  - Prevención de cruces de horario (CA3): TCN-014, 015, 016, 017, 018
 *  - Reprogramación (CA2): updateAppointmentService, TCN-019
 *  - Datos para la matriz/panel (HU5): getAppointmentsByFilterService
 */
const { db } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: any = {
    patient: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    office: { findUnique: vi.fn() },
    appointment: {
      findFirst: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
    employeeLeave: { findFirst: vi.fn() },
    // Al reprogramar se cancelan y replanifican los recordatorios de la cita (HU-0006).
    appointmentReminder: { updateMany: vi.fn(async () => ({ count: 0 })), createMany: vi.fn(async () => ({ count: 0 })) },
  }
  db.$transaction = vi.fn((cb: (tx: typeof db) => unknown) => cb(db))
  // El backend bloquea la cita con SELECT ... FOR UPDATE antes de editarla (lockAppointment).
  ;(db as Record<string, unknown>).$queryRaw = vi.fn(async () => [])
  return { db }
})

vi.mock("@back/lib/prisma", () => ({ default: db }))
// Los recordatorios (HU-0006) tienen sus propias pruebas: aquí solo se aísla la reprogramación.
vi.mock("@back/features/appointmentReminders/planning", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  lockAppointment: vi.fn(async () => undefined),
  refreshAppointmentReminders: vi.fn(async () => 2),
}))

import {
  createAppointmentService,
  updateAppointmentService,
  getAppointmentsByFilterService,
} from "@back/features/appointment/service"

const validInput = {
  startDate: "2030-01-01T09:00:00.000Z",
  endDate: "2030-01-01T10:00:00.000Z",
  reason: "Consulta inicial",
  officeId: "office-1",
  psychologistId: "psych-1",
  patientId: "patient-1",
  type: "PARTICULAR" as const,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, "log").mockImplementation(() => {})

  db.patient.findUnique.mockResolvedValue({
    id: "patient-1",
    firstName: "Ana",
    lastName: "García",
    isActive: true,
  })
  db.user.findUnique.mockResolvedValue({
    id: "psych-1",
    isActive: true,
    roles: [{ role: { name: RoleType.PSYCHOLOGIST } }],
  })
  db.office.findUnique.mockResolvedValue({ id: "office-1", name: "Consultorio 1", isActive: true })
  db.appointment.findFirst.mockResolvedValue(null)
  db.employeeLeave.findFirst.mockResolvedValue(null)
  db.appointment.create.mockResolvedValue({ id: "appt-1", ...validInput })

  db.appointment.findUnique.mockResolvedValue({
    id: "appt-1",
    status: "PENDING",
    startDate: new Date("2030-01-01T09:00:00.000Z"),
    endDate: new Date("2030-01-01T10:00:00.000Z"),
    userId: "psych-1",
    officeId: "office-1",
    patientId: "patient-1",
  })
  // El servicio compara la fecha guardada con la anterior para replanificar recordatorios.
  db.appointment.update.mockResolvedValue({ id: "appt-1", status: "PENDING", startDate: new Date("2030-01-01T11:00:00.000Z"), endDate: new Date("2030-01-01T12:00:00.000Z"), patientId: "patient-1", userId: "psych-1", officeId: "office-1" })
})

describe("createAppointmentService — camino feliz", () => {
  it("TCN-PE-CIT-ADM-026 — crea la cita cuando no hay conflictos", async () => {
    const result = await createAppointmentService(validInput)
    expect(db.appointment.create).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ id: "appt-1" })
  })
})

describe("TCN-PE-CIT-ADM-014 — Cruce de horario con el psicólogo", () => {
  it("TCN-PE-CIT-ADM-027 — lanza 409 si el psicólogo ya tiene una cita en el rango", async () => {
    db.appointment.findFirst.mockResolvedValueOnce({
      id: "other-appt",
      startDate: new Date("2030-01-01T09:30:00.000Z"),
      endDate: new Date("2030-01-01T10:30:00.000Z"),
    })
    await expect(createAppointmentService(validInput)).rejects.toMatchObject({ statusCode: 409 })
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
})

describe("TCN-PE-CIT-ADM-015 — Cruce de horario con la oficina", () => {
  it("TCN-PE-CIT-ADM-028 — lanza 409 si la oficina ya está reservada en el rango", async () => {
    db.appointment.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "office-appt",
        startDate: new Date("2030-01-01T09:00:00.000Z"),
        endDate: new Date("2030-01-01T10:00:00.000Z"),
      })
    await expect(createAppointmentService(validInput)).rejects.toMatchObject({ statusCode: 409 })
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
})

describe("TCN-PE-CIT-ADM-016 — Psicólogo de permiso", () => {
  it("TCN-PE-CIT-ADM-029 — lanza 409 si el psicólogo está de permiso en el rango", async () => {
    db.employeeLeave.findFirst.mockResolvedValue({
      id: "leave-1",
      startDate: new Date("2030-01-01T00:00:00.000Z"),
      endDate: new Date("2030-01-02T00:00:00.000Z"),
    })
    await expect(createAppointmentService(validInput)).rejects.toMatchObject({ statusCode: 409 })
    expect(db.appointment.create).not.toHaveBeenCalled()
  })
})

describe("TCN-PE-CIT-ADM-017 — Paciente inactivo o inexistente", () => {
  it("TCN-PE-CIT-ADM-030 — lanza 404 si el paciente no existe", async () => {
    db.patient.findUnique.mockResolvedValue(null)
    await expect(createAppointmentService(validInput)).rejects.toMatchObject({ statusCode: 404 })
  })

  it("TCN-PE-CIT-ADM-030 — lanza 404 si el paciente está inactivo", async () => {
    db.patient.findUnique.mockResolvedValue({ id: "patient-1", isActive: false })
    await expect(createAppointmentService(validInput)).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe("TCN-PE-CIT-ADM-018 — Usuario sin rol de psicólogo", () => {
  it("TCN-PE-CIT-ADM-031 — lanza 400 si el usuario no tiene rol PSYCHOLOGIST", async () => {
    db.user.findUnique.mockResolvedValue({
      id: "psych-1",
      isActive: true,
      roles: [{ role: { name: RoleType.ADMIN } }],
    })
    await expect(createAppointmentService(validInput)).rejects.toMatchObject({ statusCode: 400 })
    expect(db.appointment.create).not.toHaveBeenCalled()
  })

  it("lanza 404 si el psicólogo no existe", async () => {
    db.user.findUnique.mockResolvedValue(null)
    await expect(createAppointmentService(validInput)).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe("updateAppointmentService — reprogramación (CA2)", () => {
  const reprogramInput = {
    params: { id: "appt-1" },
    body: { startDate: "2030-01-01T11:00:00.000Z", endDate: "2030-01-01T12:00:00.000Z" },
  }

  it("TCN-PE-CIT-ADM-033 — CA2: actualiza fecha/hora a un bloque libre sin recrear la cita", async () => {
    const result = await updateAppointmentService(reprogramInput)
    expect(db.appointment.update).toHaveBeenCalledTimes(1)
    expect(db.appointment.create).not.toHaveBeenCalled()
    expect(result).toMatchObject({ id: "appt-1" })
  })

  it("TCN-PE-CIT-ADM-019 / TCN-PE-CIT-ADM-032: lanza 400 al editar una cita CANCELED", async () => {
    db.appointment.findUnique.mockResolvedValue({
      id: "appt-1",
      status: "CANCELED",
      startDate: new Date("2030-01-01T09:00:00.000Z"),
      endDate: new Date("2030-01-01T10:00:00.000Z"),
      userId: "psych-1",
      officeId: "office-1",
      patientId: "patient-1",
    })
    await expect(updateAppointmentService(reprogramInput)).rejects.toMatchObject({ statusCode: 400 })
    expect(db.appointment.update).not.toHaveBeenCalled()
  })

  it("lanza 404 si la cita a actualizar no existe", async () => {
    db.appointment.findUnique.mockResolvedValue(null)
    await expect(updateAppointmentService(reprogramInput)).rejects.toMatchObject({ statusCode: 404 })
  })

  it("TCN-PE-CIT-ADM-014 (update): lanza 409 si el nuevo bloque cruza con otra cita del psicólogo", async () => {
    db.appointment.findFirst.mockResolvedValueOnce({
      id: "other-appt",
      startDate: new Date("2030-01-01T11:30:00.000Z"),
      endDate: new Date("2030-01-01T12:30:00.000Z"),
    })
    await expect(updateAppointmentService(reprogramInput)).rejects.toMatchObject({ statusCode: 409 })
    expect(db.appointment.update).not.toHaveBeenCalled()
  })
})

describe("getAppointmentsByFilterService — datos para la matriz (panel HU6)", () => {
  it("TCN-PE-CIT-ADM-034 — mapea las citas al formato de evento del calendario", async () => {
    db.user.findUnique.mockResolvedValue({ id: "psych-1" })
    db.appointment.findMany.mockResolvedValue([
      {
        id: "appt-1",
        reason: "Consulta",
        startDate: new Date("2030-01-01T09:00:00.000Z"),
        endDate: new Date("2030-01-01T10:00:00.000Z"),
        status: "PENDING",
        type: "PARTICULAR",
        office: { name: "Consultorio 1" },
        user: { firstName: "María", lastName: "Gómez" },
        patient: { firstName: "Ana", lastName: "García" },
      },
    ])

    const result = await getAppointmentsByFilterService({
      params: { id: "psych-1" },
      filterType: "psychologist",
    })

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      title: "Consulta",
      resource: {
        id: "appt-1",
        officeName: "Consultorio 1",
        psychologistName: "María Gómez",
        patientName: "Ana García",
        status: "PENDING",
        type: "PARTICULAR",
      },
    })
  })

  it("lanza 404 si la entidad (psicólogo) no existe", async () => {
    db.user.findUnique.mockResolvedValue(null)
    await expect(
      getAppointmentsByFilterService({ params: { id: "nope" }, filterType: "psychologist" })
    ).rejects.toMatchObject({ statusCode: 404 })
  })
})
