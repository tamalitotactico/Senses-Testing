import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { AppointmentConfirmationToken, Prisma, PrismaClient } from "@prisma/client";
import { ConfirmationConfig } from "./config";
import { lockAppointment, patientPhoneE164 } from "../appointmentReminders/planning";

export type ConfirmationResult = "available" | "confirmed" | "already" | "declined" | "already_declined" | "invalid";
export type ConfirmationView = { result: ConfirmationResult; details?: { patientName: string; startDate: Date; endDate: Date; officeName: string } };
type Binding = Pick<AppointmentConfirmationToken, "appointmentId" | "version" | "patientId" | "recipient" | "reminderId" | "expiresAt">;
export const tokenDigest = (token: string) => createHash("sha256").update(token).digest("hex");
function tokenValue(row: Binding & { id: string }, config: ConfirmationConfig) {
  const data = JSON.stringify(["appointment-confirmation-v1", row.id, row.appointmentId, row.version,
    row.patientId, row.recipient, row.reminderId, row.expiresAt.toISOString()]);
  return `${row.id}.${createHmac("sha256", config.secret).update(data).digest("base64url")}`;
}
function matches(token: string, hash: string) {
  const expected = Buffer.from(hash, "hex");
  const actual = Buffer.from(tokenDigest(token), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function tokenId(token: string) {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.[A-Za-z0-9_-]{43}$/.test(token)
    ? token.slice(0, 36) : null;
}

// Called only inside the worker's independent durable-intent transaction. Its
// outer transaction already holds appointment/patient locks. The only FK here
// targets the reminder, which this same inner transaction has locked itself.
export async function issueConfirmation(tx: Prisma.TransactionClient, binding: Binding, config: ConfirmationConfig) {
  let record = await tx.appointmentConfirmationToken.findFirst({
    where: { reminderId: binding.reminderId, appointmentId: binding.appointmentId, version: binding.version,
      patientId: binding.patientId, recipient: binding.recipient, expiresAt: binding.expiresAt, revokedAt: null, usedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!record) {
    const row = { ...binding, id: randomUUID() };
    record = await tx.appointmentConfirmationToken.create({ data: { ...row, tokenHash: tokenDigest(tokenValue(row, config)) } });
  }
  const token = tokenValue(record, config);
  if (!matches(token, record.tokenHash)) throw new Error("CONFIRMATION_SECRET_CHANGED_DURING_RETRY");
  return `${config.baseUrl}/c/${token}`;
}

const withBinding = { reminder: { include: { appointment: { include: {
  patient: { select: { id: true, firstName: true, lastName: true, phoneNumber: true, isActive: true } },
  office: { select: { name: true } },
} } } } } as const;
type TokenWithBinding = Prisma.AppointmentConfirmationTokenGetPayload<{ include: typeof withBinding }>;
function evaluate(row: TokenWithBinding, token: string, now: Date): ConfirmationResult {
  const appointment = row.reminder.appointment;
  const patient = appointment.patient;
  if (!matches(token, row.tokenHash) || now >= row.expiresAt || now >= appointment.startDate
    || row.expiresAt.getTime() !== appointment.startDate.getTime()
    || appointment.status !== "PENDING" || row.appointmentId !== appointment.id
    || row.version !== appointment.reminderVersion || row.reminder.version !== row.version
    || row.patientId !== patient.id || !patient.isActive || patientPhoneE164(patient.phoneNumber) !== row.recipient) return "invalid";
  if (row.revokedAt && !["CONFIRMED", "DECLINED"].includes(row.revokedReason ?? "")) return "invalid";
  if (appointment.confirmedAt && appointment.confirmedVersion === row.version) return "already";
  if (appointment.declinedAt && appointment.declinedVersion === row.version) return "already_declined";
  if (row.usedAt || row.revokedAt) return "invalid";
  return "available";
}

export class AppointmentConfirmationService {
  constructor(private db: PrismaClient, private clock: () => Date = () => new Date()) {}
  async inspect(token: string): Promise<ConfirmationResult> {
    return (await this.inspectDetails(token)).result;
  }
  // Consulta datos mínimos del enlace válido sin consumirlo.
  async inspectDetails(token: string): Promise<ConfirmationView> {
    const id = tokenId(token);
    if (!id) return { result: "invalid" };
    const row = await this.db.appointmentConfirmationToken.findUnique({ where: { id }, include: withBinding });
    const result = row ? evaluate(row, token, this.clock()) : "invalid";
    if (!row || result === "invalid") return { result };
    const appointment = row.reminder.appointment;
    return { result, details: { patientName: `${appointment.patient.firstName} ${appointment.patient.lastName}`,
      startDate: appointment.startDate, endDate: appointment.endDate, officeName: appointment.office.name } };
  }
  // Registra la primera respuesta y revoca enlaces hermanos en una transacción.
  async confirm(token: string, decision: "yes" | "no" = "yes"): Promise<ConfirmationResult> {
    if (decision !== "yes" && decision !== "no") return "invalid";
    const id = tokenId(token);
    if (!id) return "invalid";
    const hint = await this.db.appointmentConfirmationToken.findUnique({ where: { id } });
    if (!hint || !matches(token, hint.tokenHash)) return "invalid";
    return this.db.$transaction(async tx => {
      // Never lock a token before its parent: same order as dispatch and edits.
      await lockAppointment(tx, hint.appointmentId);
      const appointment = await tx.appointment.findUnique({ where: { id: hint.appointmentId } });
      if (!appointment) return "invalid";
      await tx.$queryRaw`SELECT "id" FROM "Patient" WHERE "id" = ${appointment.patientId} FOR UPDATE`;
      const row = await tx.appointmentConfirmationToken.findUnique({ where: { id }, include: withBinding });
      if (!row) return "invalid";
      const now = this.clock(); // Read AFTER waiting for locks, including the exact expiry boundary.
      const result = evaluate(row, token, now);
      if (result !== "available") return result;
      await tx.appointment.update({ where: { id: row.appointmentId }, data: decision === "yes"
        ? { confirmedAt: now, confirmedVersion: row.version, declinedAt: null, declinedVersion: null }
        : { declinedAt: now, declinedVersion: row.version, confirmedAt: null, confirmedVersion: null } });
      await tx.appointmentConfirmationToken.update({ where: { id }, data: { usedAt: now } });
      await tx.appointmentConfirmationToken.updateMany({
        where: { appointmentId: row.appointmentId, version: row.version, id: { not: id }, revokedAt: null },
        data: { revokedAt: now, revokedReason: decision === "yes" ? "CONFIRMED" : "DECLINED" },
      });
      return decision === "yes" ? "confirmed" : "declined";
    }, { timeout: 55_000, maxWait: 5000 });
  }
}
