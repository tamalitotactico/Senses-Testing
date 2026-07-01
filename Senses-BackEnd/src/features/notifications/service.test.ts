import { describe, it, expect, vi, beforeEach } from "vitest"

/**
 * Catálogo de Pruebas — HU-0006 (CA3 — infraestructura de tiempo real)
 * Pruebas del servicio de notificaciones, que es la base de la alerta
 * en tiempo real al usuario (WebSocket / socket.io).
 *
 * Se mockea Prisma y el módulo de socket (getIo) para verificar que al crear
 * una notificación se emite el evento "new_notification" a la sala privada
 * del usuario destinatario (`user_room_${userId}`).
 */
const { db, emitMock, toMock, getIoMock } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: any = {
    notification: {
      create: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
  }
  const emitMock = vi.fn()
  const toMock = vi.fn(() => ({ emit: emitMock }))
  const getIoMock = vi.fn(() => ({ to: toMock }))
  return { db, emitMock, toMock, getIoMock }
})

vi.mock("../../lib/prisma", () => ({ default: db }))
vi.mock("../../lib/socket", () => ({ getIo: getIoMock }))

import {
  createNotificationService,
  markNotificationAsReadService,
} from "./service"

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("createNotificationService — emisión en tiempo real (CA3)", () => {
  it("crea la notificación y la emite a la sala privada del usuario destinatario", async () => {
    const notification = {
      id: "notif-1",
      title: "Horario ocupado",
      message: "El bloque acaba de ser reservado",
      userId: "user-2",
    }
    db.notification.create.mockResolvedValue(notification)

    const result = await createNotificationService({
      title: "Horario ocupado",
      message: "El bloque acaba de ser reservado",
      userId: "user-2",
    })

    expect(db.notification.create).toHaveBeenCalledTimes(1)
    // Se emite a la sala correcta y con el evento esperado.
    expect(toMock).toHaveBeenCalledWith("user_room_user-2")
    expect(emitMock).toHaveBeenCalledWith("new_notification", notification)
    expect(result).toBe(notification)
  })

  it("no falla la creación si la emisión por WebSocket lanza error", async () => {
    const notification = { id: "notif-2", userId: "user-3" }
    db.notification.create.mockResolvedValue(notification)
    getIoMock.mockImplementationOnce(() => {
      throw new Error("Socket.io not initialized!")
    })

    // No debe propagar el error: la notificación se crea igual.
    const result = await createNotificationService({
      title: "t",
      message: "m",
      userId: "user-3",
    })

    expect(result).toBe(notification)
    expect(emitMock).not.toHaveBeenCalled()
  })
})

describe("markNotificationAsReadService", () => {
  it("marca como leída cuando la notificación existe y pertenece al usuario", async () => {
    db.notification.findFirst.mockResolvedValue({ id: "notif-1", userId: "user-1" })
    db.notification.update.mockResolvedValue({ id: "notif-1", isRead: true })

    const result = await markNotificationAsReadService("user-1", "notif-1")

    expect(db.notification.update).toHaveBeenCalledWith({
      where: { id: "notif-1" },
      data: { isRead: true },
    })
    expect(result).toMatchObject({ isRead: true })
  })

  it("lanza 404 si la notificación no existe o no pertenece al usuario", async () => {
    db.notification.findFirst.mockResolvedValue(null)
    await expect(
      markNotificationAsReadService("user-1", "missing")
    ).rejects.toMatchObject({ statusCode: 404 })
    expect(db.notification.update).not.toHaveBeenCalled()
  })
})
