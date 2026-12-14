import { describe, it, expect, vi, beforeEach } from "vitest"

/**
 * Catálogo de Pruebas — HU-0006 (CA2 — Notificación Visual Destacada / CA3 — Caducidad)
 * Pruebas del servicio de recordatorios institucionales.
 *
 * Se mockea Prisma y el módulo reminderScheduler para verificar que:
 *  - Al crear un recordatorio se programa el envío automático de notificaciones.
 *  - Al cancelar/finalizar un recordatorio se cancelan los timers.
 *  - La paginación y los filtros de la lista funcionan correctamente.
 *
 * TCN-PE-EVT-ADM-009 a TCN-PE-EVT-ADM-015
 */

const { db, scheduleMock, cancelMock } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: any = {
    reminder: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      delete: vi.fn(),
    },
  }
  const scheduleMock = vi.fn()
  const cancelMock = vi.fn()
  return { db, scheduleMock, cancelMock }
})

vi.mock("@back/lib/prisma", () => ({ default: db }))
vi.mock("@back/lib/reminderScheduler", () => ({
  scheduleReminderNotifications: scheduleMock,
  cancelReminderTimers: cancelMock,
}))

import {
  createReminderService,
  updateReminderService,
  getAllRemindersService,
  deleteReminderService,
} from "@back/features/reminders/service"

beforeEach(() => {
  vi.clearAllMocks()
})

const ADMIN_ID = "admin-uuid-001"
const RECIPIENT_ID = "6ba7b810-9dad-11d1-80b4-00c04fd430c8"
const REMINDER_ID = "reminder-uuid-001"

const MOCK_REMINDER = {
  id: REMINDER_ID,
  title: "Reunión Mensual de Casos Clínicos",
  description: null,
  type: "MEETING",
  eventDate: new Date("2030-01-15T10:00:00.000Z"),
  status: "SCHEDULED",
  createdById: ADMIN_ID,
  recipients: [
    {
      user: { id: RECIPIENT_ID, email: "psicologo@senses.com", firstName: "María" },
    },
  ],
}

describe("createReminderService — TCN-PE-EVT-ADM-009", () => {
  it("almacena el recordatorio con destinatarios y programa el envío automático de notificaciones", async () => {
    db.reminder.create.mockResolvedValue(MOCK_REMINDER)

    const result = await createReminderService(
      {
        title: "Reunión Mensual de Casos Clínicos",
        type: "MEETING" as any,
        eventDate: new Date("2030-01-15T10:00:00.000Z"),
        recipientIds: [RECIPIENT_ID],
      },
      ADMIN_ID
    )

    // Persiste el recordatorio incluyendo los destinatarios
    expect(db.reminder.create).toHaveBeenCalledTimes(1)
    expect(db.reminder.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: "Reunión Mensual de Casos Clínicos",
          createdById: ADMIN_ID,
          recipients: { create: [{ userId: RECIPIENT_ID }] },
        }),
      })
    )
    // Programa los timers de notificación (1 día, 1 hora, 15 min antes)
    expect(scheduleMock).toHaveBeenCalledTimes(1)
    expect(scheduleMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: REMINDER_ID, title: "Reunión Mensual de Casos Clínicos" })
    )
    expect(result).toBe(MOCK_REMINDER)
  })
})

describe("getAllRemindersService", () => {
  it("TCN-PE-EVT-ADM-010 — retorna lista paginada con metadatos (total, páginas)", async () => {
    const mockList = [MOCK_REMINDER]
    db.reminder.findMany.mockResolvedValue(mockList)
    db.reminder.count.mockResolvedValue(1)

    const result = await getAllRemindersService({ page: 1, take: 10 })

    expect(result.data).toEqual(mockList)
    expect(result.meta).toEqual({ total: 1, page: 1, take: 10, totalPages: 1 })
  })

  it("TCN-PE-EVT-ADM-011 — filtra por status 'SCHEDULED' en la consulta a BD", async () => {
    db.reminder.findMany.mockResolvedValue([])
    db.reminder.count.mockResolvedValue(0)

    await getAllRemindersService({ status: "SCHEDULED" as any })

    expect(db.reminder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "SCHEDULED" }),
      })
    )
  })
})

describe("updateReminderService", () => {
  it("TCN-PE-EVT-ADM-012 — status CANCELLED cancela los timers sin reprogramar nuevos", async () => {
    db.reminder.findUnique.mockResolvedValue({ id: REMINDER_ID })
    db.reminder.update.mockResolvedValue({ ...MOCK_REMINDER, status: "CANCELLED", recipients: [] })

    await updateReminderService(REMINDER_ID, { status: "CANCELLED" as any })

    expect(cancelMock).toHaveBeenCalledWith(REMINDER_ID)
    expect(scheduleMock).not.toHaveBeenCalled()
  })

  it("TCN-PE-EVT-ADM-013 — recordatorio inexistente lanza error 404", async () => {
    db.reminder.findUnique.mockResolvedValue(null)

    await expect(
      updateReminderService("no-existe", { title: "Nuevo título" })
    ).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe("deleteReminderService", () => {
  it("TCN-PE-EVT-ADM-014 — elimina el recordatorio y cancela sus timers de notificación", async () => {
    db.reminder.findUnique.mockResolvedValue({ id: REMINDER_ID })
    db.reminder.delete.mockResolvedValue({})

    const result = await deleteReminderService(REMINDER_ID)

    expect(db.reminder.delete).toHaveBeenCalledWith({ where: { id: REMINDER_ID } })
    expect(cancelMock).toHaveBeenCalledWith(REMINDER_ID)
    expect(result).toMatchObject({ message: expect.stringContaining("eliminado") })
  })

  it("TCN-PE-EVT-ADM-015 — recordatorio inexistente lanza error 404 y no borra nada", async () => {
    db.reminder.findUnique.mockResolvedValue(null)

    await expect(deleteReminderService("no-existe")).rejects.toMatchObject({ statusCode: 404 })
    expect(db.reminder.delete).not.toHaveBeenCalled()
  })
})
