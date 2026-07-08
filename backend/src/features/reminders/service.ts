import { ReminderStatus } from "@prisma/client";
import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import { scheduleReminderNotifications, cancelReminderTimers, ScheduledReminder } from "../../lib/reminderScheduler";
import type {
  CreateReminderInput,
  UpdateReminderInput,
  GetRemindersPaginatedInput,
} from "./schema";

export const createReminderService = async (data: CreateReminderInput, createdById: string) => {
  const { recipientIds, ...restData } = data;

  const reminder = await prisma.reminder.create({
    data: {
      ...restData,
      createdById,
      recipients: {
        create: recipientIds.map((userId) => ({
          userId,
        })),
      },
    },
    include: {
      recipients: {
        include: {
          user: { select: { id: true, email: true, firstName: true } },
        },
      },
    },
  });

  const scheduledReminder: ScheduledReminder = {
    id: reminder.id,
    title: reminder.title,
    description: reminder.description,
    type: reminder.type,
    eventDate: reminder.eventDate,
    recipients: reminder.recipients.map((r) => r.user),
  };

  scheduleReminderNotifications(scheduledReminder);

  return reminder;
};

export const updateReminderService = async (id: string, data: UpdateReminderInput) => {
  const { recipientIds, ...restData } = data;

  const existingReminder = await prisma.reminder.findUnique({
    where: { id },
  });

  if (!existingReminder) {
    throw new AppError("Recordatorio no encontrado", 404);
  }

  const updateData: any = { ...restData };

  if (recipientIds) {
    updateData.recipients = {
      deleteMany: {},
      create: recipientIds.map((userId) => ({
        userId,
      })),
    };
  }

  const reminder = await prisma.reminder.update({
    where: { id },
    data: updateData,
    include: {
      recipients: {
        include: {
          user: { select: { id: true, email: true, firstName: true } },
        },
      },
    },
  });

  if (reminder.status === ReminderStatus.CANCELLED || reminder.status === ReminderStatus.DONE) {
    cancelReminderTimers(reminder.id);
  } else {
    const scheduledReminder: ScheduledReminder = {
      id: reminder.id,
      title: reminder.title,
      description: reminder.description,
      type: reminder.type,
      eventDate: reminder.eventDate,
      recipients: reminder.recipients.map((r) => r.user),
    };
    scheduleReminderNotifications(scheduledReminder);
  }

  return reminder;
};

export const getAllRemindersService = async (params: GetRemindersPaginatedInput) => {
  const { page = 1, take = 10, search, status } = params;
  const skip = (page - 1) * take;

  const where: any = {};

  if (search) {
    where.title = { contains: search, mode: "insensitive" };
  }

  if (status) {
    where.status = status;
  }

  const [reminders, total] = await Promise.all([
    prisma.reminder.findMany({
      where,
      skip,
      take,
      orderBy: { eventDate: "asc" },
      include: {
        recipients: {
          include: {
            user: { select: { id: true, firstName: true, lastName: true, email: true } },
          },
        },
      },
    }),
    prisma.reminder.count({ where }),
  ]);

  return {
    data: reminders,
    meta: {
      total,
      page,
      take,
      totalPages: Math.ceil(total / take),
    },
  };
};

export const deleteReminderService = async (id: string) => {
  const existingReminder = await prisma.reminder.findUnique({
    where: { id },
  });

  if (!existingReminder) {
    throw new AppError("Recordatorio no encontrado", 404);
  }

  await prisma.reminder.delete({
    where: { id },
  });

  cancelReminderTimers(id);

  return { message: "Recordatorio eliminado con éxito" };
};
