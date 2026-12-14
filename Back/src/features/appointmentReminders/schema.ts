import { z } from "zod";
import { AppointmentReminderChannel, AppointmentReminderStatus } from "@prisma/client";

export const listAppointmentRemindersQuery = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  take: z.coerce.number().int().min(1).max(100).default(20),
  appointmentId: z.string().uuid().optional(),
  patientId: z.string().uuid().optional(),
  psychologistId: z.string().uuid().optional(),
  officeId: z.string().uuid().optional(),
  channel: z.nativeEnum(AppointmentReminderChannel).optional(),
  status: z.nativeEnum(AppointmentReminderStatus).optional(),
  leadMinutes: z.coerce.number().refine(value => value === 60 || value === 1440).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
}).strict().refine(q => !q.from || !q.to || new Date(q.from) < new Date(q.to), {
  message: "to must be greater than from", path: ["to"],
});
export type ListAppointmentRemindersQuery = z.infer<typeof listAppointmentRemindersQuery>;
