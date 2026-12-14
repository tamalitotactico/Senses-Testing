import { z } from "zod";

export const getNotificationsPaginatedSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).optional(),
    take: z.coerce.number().min(1).optional(),
    isRead: z.coerce.boolean().optional(),
  }),
});

export type GetNotificationsPaginatedInput = z.infer<typeof getNotificationsPaginatedSchema>["query"];

export const markAsReadSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de notificación inválido"),
  }),
});

export const createNotificationSchema = z.object({
  body: z.object({
    title: z.string().min(1, "El título es obligatorio"),
    message: z.string().min(1, "El mensaje es obligatorio"),
    type: z.string().optional(),
    userId: z.string().uuid("El ID de usuario debe ser válido"),
  }),
});

export type CreateNotificationInput = z.infer<typeof createNotificationSchema>["body"];

export const updateNotificationSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de notificación inválido"),
  }),
  body: z.object({
    title: z.string().min(1, "El título no puede estar vacío").optional(),
    message: z.string().min(1, "El mensaje no puede estar vacío").optional(),
    type: z.string().optional(),
    isRead: z.boolean().optional(),
  }),
});

export type UpdateNotificationInput = z.infer<typeof updateNotificationSchema>["body"];

export const deleteNotificationSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de notificación inválido"),
  }),
});
