import { Appointment, Prisma } from "@prisma/client";
import { parsePhoneNumberFromString } from "libphonenumber-js";

export function patientPhoneE164(value: string): string | null {
  // Legacy national numbers belong to Peru. Never guess another country.
  const input = value.trim();
  if (!/^9\d{8}$/.test(input) && !/^\+[1-9]\d{7,14}$/.test(input)) return null;
  const phone = parsePhoneNumberFromString(input, "PE");
  return phone?.isValid() ? phone.number : null;
}

// Genera recordatorios por WhatsApp por anticipación, omitiendo horarios ya vencidos.
export function planReminders(appointment: Pick<Appointment, "id" | "startDate" | "status" | "reminderVersion">, now = new Date()) {
  if (appointment.status !== "PENDING") return [];
  return [1440, 60].flatMap((leadMinutes) => {
    const scheduledAt = new Date(appointment.startDate.getTime() - leadMinutes * 60_000);
    if (scheduledAt < now) return [];
    return [{
      appointmentId: appointment.id, version: appointment.reminderVersion,
      appointmentStartAt: appointment.startDate, leadMinutes, channel: "WHATSAPP" as const,
      scheduledAt, nextAttemptAt: scheduledAt,
    }];
  });
}

// Guarda la planificación dentro de la transacción de la cita, sin duplicados.
export async function scheduleAppointmentReminders(tx: Prisma.TransactionClient, appointment: Parameters<typeof planReminders>[0], now = new Date()) {
  const data = planReminders(appointment, now);
  if (data.length) await tx.appointmentReminder.createMany({ data, skipDuplicates: true });
}

// Same lock order as dispatch: appointment, patient, reminder. Serializes edits/backfill.
export async function lockAppointment(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Appointment" WHERE "id" = ${id} FOR UPDATE`;
}

export async function cancelAppointmentReminders(tx: Prisma.TransactionClient, appointmentId: string) {
  // An abandoned send may already exist at the provider. Preserve that uncertainty.
  await tx.appointmentReminder.updateMany({
    where: { appointmentId, status: "SENDING" },
    data: { status: "UNKNOWN", claimToken: null, leaseUntil: null, lastError: "APPOINTMENT_CHANGED_DURING_INTERRUPTED_SEND" },
  });
  await tx.appointmentReminder.updateMany({
    where: { appointmentId, status: { in: ["PENDING", "CLAIMED"] } },
    data: { status: "CANCELED", claimToken: null, leaseUntil: null, lastError: "APPOINTMENT_CHANGED" },
  });
  await tx.appointmentConfirmationToken.updateMany({
    where: { appointmentId, OR: [{ revokedAt: null }, { revokedReason: { in: ["CONFIRMED", "DECLINED"] } }] },
    data: { revokedAt: new Date(), revokedReason: "APPOINTMENT_CHANGED" },
  });
}

export async function refreshAppointmentReminders(tx: Prisma.TransactionClient, appointment: Appointment, resetConfirmation = false) {
  await cancelAppointmentReminders(tx, appointment.id);
  const updated = await tx.appointment.update({
    where: { id: appointment.id }, data: { reminderVersion: { increment: 1 }, ...(resetConfirmation ? { confirmedAt: null, confirmedVersion: null, declinedAt: null, declinedVersion: null } : {}) },
  });
  await scheduleAppointmentReminders(tx, updated);
  return updated.reminderVersion;
}
