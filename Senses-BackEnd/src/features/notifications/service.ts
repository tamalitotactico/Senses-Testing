import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import { getIo } from "../../lib/socket";
import type { GetNotificationsPaginatedInput, CreateNotificationInput } from "./schema";

export const getNotificationsService = async (userId: string, params: GetNotificationsPaginatedInput) => {
  const page = params.page ? Number(params.page) : 1;
  const take = params.take ? Number(params.take) : 10;
  const skip = (page - 1) * take;

  const where: any = { userId };
  if (params.isRead !== undefined) {
    where.isRead = params.isRead === "true" || params.isRead === true;
  }


  const [notifications, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
    }),
    prisma.notification.count({ where }),
  ]);

  return {
    data: notifications,
    meta: {
      total,
      page,
      take,
      totalPages: Math.ceil(total / take),
    },
  };
};

export const markNotificationAsReadService = async (userId: string, notificationId: string) => {
  const notification = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
  });

  if (!notification) {
    throw new AppError("Notificación no encontrada", 404);
  }

  return prisma.notification.update({
    where: { id: notificationId },
    data: { isRead: true },
  });
};

export const markAllNotificationsAsReadService = async (userId: string) => {
  return prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });
};

export const updateNotificationService = async (userId: string, notificationId: string, data: any) => {
  const notification = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
  });

  if (!notification) {
    throw new AppError("Notificación no encontrada", 404);
  }

  return prisma.notification.update({
    where: { id: notificationId },
    data,
  });
};

export const deleteNotificationService = async (userId: string, notificationId: string) => {
  const notification = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
  });

  if (!notification) {
    throw new AppError("Notificación no encontrada", 404);
  }

  return prisma.notification.delete({
    where: { id: notificationId },
  });
};

export const createNotificationService = async (data: CreateNotificationInput) => {
  const notification = await prisma.notification.create({
    data,
  });

  // Emitir por webSockets al usuario destinatario
  try {
    const io = getIo();
    io.to(`user_room_${notification.userId}`).emit("new_notification", notification);
  } catch (error) {
    console.error("[Notifications] Error emitiendo WebSocket al crear notificación manual", error);
  }

  return notification;
};
