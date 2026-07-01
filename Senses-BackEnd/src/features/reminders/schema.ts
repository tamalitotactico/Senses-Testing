import { z } from "zod";
import { ReminderType, ReminderStatus } from "@prisma/client";

export const createReminderSchema = z.object({
  body: z.object({
    title: z.string().min(1, "El título es requerido"),
    description: z.string().optional(),
    type: z.nativeEnum(ReminderType),
    eventDate: z.coerce.date(),
    recipientIds: z.array(z.string().uuid("ID de usuario inválido")).min(1, "Debe tener al menos un destinatario"),
  }),
});

export type CreateReminderInput = z.infer<typeof createReminderSchema>["body"];

export const updateReminderSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de recordatorio inválido"),
  }),
  body: z.object({
    title: z.string().min(1, "El título es requerido").optional(),
    description: z.string().optional(),
    type: z.nativeEnum(ReminderType).optional(),
    eventDate: z.coerce.date().optional(),
    status: z.nativeEnum(ReminderStatus).optional(),
    recipientIds: z.array(z.string().uuid("ID de usuario inválido")).optional(),
  }),
});

export type UpdateReminderInput = z.infer<typeof updateReminderSchema>["body"];

export const deleteReminderSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de recordatorio inválido"),
  }),
});

export const getRemindersPaginatedSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).optional(),
    take: z.coerce.number().min(1).optional(),
    search: z.string().optional(),
    status: z.nativeEnum(ReminderStatus).optional(),
  }),
});

export type GetRemindersPaginatedInput = z.infer<typeof getRemindersPaginatedSchema>["query"];
