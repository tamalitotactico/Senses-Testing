import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma";
import { ListAppointmentRemindersQuery } from "./schema";

// Campos de la tabla y su vista previa, accesibles solo para ADMIN y ADMISSION.
const publicReminderSelect = {
  id: true, appointmentId: true, version: true, channel: true, status: true,
  leadMinutes: true, scheduledAt: true, attempts: true,
  appointment: { select: {
    startDate: true, confirmedAt: true, confirmedVersion: true,
    patient: { select: { firstName: true, lastName: true, phoneNumber: true } },
    user: { select: { firstName: true, lastName: true } },
    office: { select: { name: true, location: { select: { name: true } } } },
  } },
} satisfies Prisma.AppointmentReminderSelect;

export async function listAppointmentReminders(query: ListAppointmentRemindersQuery) {
  const { page, take, appointmentId, patientId, psychologistId, officeId, channel, status, leadMinutes, from, to } = query;
  const where: Prisma.AppointmentReminderWhereInput = {
    appointmentId, channel, status, leadMinutes,
    ...(from || to ? { scheduledAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lt: new Date(to) } : {}) } } : {}),
    ...(patientId || psychologistId || officeId ? { appointment: { patientId, userId: psychologistId, officeId } } : {}),
  };
  // Mantiene el total y la página consistentes mientras el worker actualiza filas.
  const [data, total] = await prisma.$transaction([
    prisma.appointmentReminder.findMany({ where, select: publicReminderSelect,
      orderBy: [{ scheduledAt: "desc" }, { id: "desc" }], skip: (page - 1) * take, take }),
    prisma.appointmentReminder.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return { data, total, page, take, totalPages: Math.ceil(total / take) };
}
