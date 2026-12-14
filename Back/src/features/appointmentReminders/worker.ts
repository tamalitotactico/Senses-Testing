import { randomUUID } from "node:crypto";
import { AppointmentReminder, Prisma, PrismaClient } from "@prisma/client";
import { ReminderConfig } from "./config";
import { lockAppointment, patientPhoneE164 } from "./planning";
import { MessagingAdapter, SendFailure } from "./providers";
import { ConfirmationConfig } from "../appointmentConfirmations/config";
import { issueConfirmation } from "../appointmentConfirmations/service";

export class ReminderWorker {
  constructor(private db: PrismaClient, private adapter: MessagingAdapter, private config: ReminderConfig,
    private clock: () => Date = () => new Date(), private confirmation: ConfirmationConfig | null = null) {}

  // Reclama filas atómicamente para coordinar las distintas instancias.
  async claim(): Promise<AppointmentReminder[]> {
    const now = this.clock();
    const lease = new Date(now.getTime() + this.config.leaseMs);
    const token = randomUUID();
    // One statement claims rows across processes; node-cron noOverlap is only local.
    return this.db.$queryRaw<AppointmentReminder[]>`
      WITH due AS (
        SELECT "id" FROM "AppointmentReminder"
        WHERE "status" = 'PENDING' AND "nextAttemptAt" <= ${now}
          AND "scheduledAt" <= ${now}
        ORDER BY "nextAttemptAt", "id" LIMIT ${this.config.batchSize}
        FOR UPDATE SKIP LOCKED
      ) UPDATE "AppointmentReminder" r
        SET "status" = 'CLAIMED', "claimToken" = ${token}, "leaseUntil" = ${lease},
            "updatedAt" = ${now}
        FROM due WHERE r."id" = due."id" RETURNING r.*`;
  }

  // Recupera reclamos vencidos sin repetir envíos de resultado incierto.
  async recover() {
    const now = this.clock();
    // Skip row locks held by active dispatch transactions, even if their lease elapsed.
    return this.db.$executeRaw`
      WITH stale AS (
        SELECT "id" FROM "AppointmentReminder"
        WHERE "status" IN ('CLAIMED', 'SENDING') AND "leaseUntil" <= ${now}
        ORDER BY "leaseUntil" LIMIT ${this.config.batchSize} FOR UPDATE SKIP LOCKED
      ) UPDATE "AppointmentReminder" r SET
        "status" = CASE WHEN r."status" = 'SENDING' THEN 'UNKNOWN'::"AppointmentReminderStatus"
                        ELSE 'PENDING'::"AppointmentReminderStatus" END,
        "lastError" = CASE WHEN r."status" = 'SENDING' THEN 'INTERRUPTED_SEND_RECONCILE' ELSE 'RECOVERED_CLAIM' END,
        "claimToken" = NULL, "leaseUntil" = NULL, "updatedAt" = ${now}
      FROM stale WHERE r."id" = stale."id"`;
  }

  // Revalida la cita y persiste la intención antes de contactar al proveedor.
  async dispatch(claim: AppointmentReminder) {
    await this.db.$transaction(async (tx) => {
      await lockAppointment(tx, claim.appointmentId);
      const appointment = await tx.appointment.findUnique({ where: { id: claim.appointmentId } });
      if (!appointment) return;
      await tx.$queryRaw`SELECT "id" FROM "Patient" WHERE "id" = ${appointment.patientId} FOR UPDATE`;
      const row = await tx.appointmentReminder.findUnique({ where: { id: claim.id } });
      if (!row || row.status !== "CLAIMED" || row.claimToken !== claim.claimToken) return;
      const finish = (data: Prisma.AppointmentReminderUpdateManyMutationInput) => tx.appointmentReminder.updateMany({
        where: { id: row.id, claimToken: claim.claimToken, status: { in: ["CLAIMED", "SENDING"] } },
        data: { ...data, claimToken: null, leaseUntil: null },
      });
      const time = this.clock();
      if (appointment.status !== "PENDING" || appointment.reminderVersion !== row.version
        || appointment.startDate.getTime() !== row.appointmentStartAt.getTime()) {
        await finish({ status: "CANCELED", lastError: "APPOINTMENT_CHANGED" }); return;
      }
      const age = time.getTime() - row.scheduledAt.getTime();
      if (age < 0 || age > this.config.toleranceMs || appointment.startDate <= time) {
        await finish({ status: "SKIPPED", lastError: "OUTSIDE_SEND_WINDOW" }); return;
      }
      if (appointment.declinedAt && appointment.declinedVersion === row.version) {
        await finish({ status: "SKIPPED", lastError: "ATTENDANCE_DECLINED" }); return;
      }
      // El SMS fue retirado: filas antiguas de ese canal nunca se envían.
      if (row.channel !== "WHATSAPP") {
        await finish({ status: "SKIPPED", lastError: "CHANNEL_DISABLED" }); return;
      }
      if (row.attempts >= this.config.maxAttempts) {
        await finish({ status: "FAILED", lastError: "ATTEMPTS_EXHAUSTED" }); return;
      }
      const adapter = this.adapter.forChannel ? this.adapter.forChannel(row.channel) : this.adapter;
      if (!adapter || adapter.channels && !adapter.channels.includes(row.channel)) {
        await finish({ status: "SKIPPED", provider: adapter?.name ?? this.adapter.name, lastError: "CHANNEL_NOT_SUPPORTED" }); return;
      }
      const patient = await tx.patient.findUniqueOrThrow({ where: { id: appointment.patientId } });
      const to = patientPhoneE164(patient.phoneNumber);
      if (!patient.isActive || !to) {
        await finish({ status: "SKIPPED", lastError: "INVALID_OR_INACTIVE_RECIPIENT" }); return;
      }
      if (row.channel === "WHATSAPP") {
        const consent = await tx.patientConsent.findFirst({
          where: { patientId: patient.id, consentType: { code: this.config.consentCode, isActive: true } },
          // Bulk consent replacement may give multiple versions the same timestamp.
          // Refusal wins a tie; never let a random UUID choose permission to send.
          orderBy: [{ createdAt: "desc" }, { accepted: "asc" }, { id: "desc" }],
        });
        if (!consent?.accepted || !consent.acceptedAt || consent.acceptedAt > time) {
          await finish({ status: "SKIPPED", lastError: "WHATSAPP_CONSENT_REQUIRED" }); return;
        }
      }
      const attempts = row.attempts + 1;
      const common = { attempts, recipient: to, provider: adapter.name };
      // Persist the send intent using a separate connection while holding the parent
      // locks. No reminder row lock has been acquired yet. Only this CAS can authorize
      // a provider call; a stale claimant cannot cross this boundary.
      const sendTime = this.clock();
      if (sendTime.getTime() > row.scheduledAt.getTime() + this.config.toleranceMs || appointment.startDate <= sendTime) {
        await finish({ status: "SKIPPED", lastError: "OUTSIDE_SEND_WINDOW" }); return;
      }
      const attendanceConfirmed = !!appointment.confirmedAt && appointment.confirmedVersion === appointment.reminderVersion;
      let confirmationUrl: string | undefined;
      const started = await this.db.$transaction(async intent => {
        const started = await intent.appointmentReminder.updateMany({
          where: { id: row.id, status: "CLAIMED", claimToken: claim.claimToken, leaseUntil: { gt: sendTime } },
          data: { ...common, status: "SENDING", leaseUntil: new Date(sendTime.getTime() + this.config.leaseMs),
            providerMessageId: adapter.requestId?.(row.id) ?? null,
            receiptCheckedAt: adapter.requestId ? sendTime : null },
        });
        if (started.count && this.confirmation && !attendanceConfirmed) {
          confirmationUrl = await issueConfirmation(intent, { reminderId: row.id, appointmentId: appointment.id,
            version: appointment.reminderVersion, patientId: patient.id, recipient: to,
            expiresAt: appointment.startDate }, this.confirmation);
        }
        return started;
      });
      if (!started.count) return;
      await tx.$queryRaw`SELECT "id" FROM "AppointmentReminder" WHERE "id" = ${claim.id} FOR UPDATE`;
      const authorized = await tx.appointmentReminder.findUnique({ where: { id: row.id } });
      if (authorized?.status !== "SENDING" || authorized.claimToken !== claim.claimToken) return;
      // Keep appointment/patient locked through dispatch: committed cancellation or
      // consent revocation cannot race the final validation and provider request.
      try {
        const result = await adapter.send({ id: row.id, channel: row.channel, to,
          startDate: appointment.startDate,
          attendanceConfirmed, confirmationUrl,
          confirmationExpiresAt: confirmationUrl ? appointment.startDate : undefined,
          expiresAt: new Date(Math.min(row.scheduledAt.getTime() + this.config.toleranceMs, appointment.startDate.getTime())),
        });
        await finish({ ...common, status: result.state, providerMessageId: result.id ?? null,
          providerStatus: result.status, acceptedAt: result.state === "ACCEPTED" ? this.clock() : null,
          receiptCheckedAt: result.state === "ACCEPTED" ? this.clock() : null, lastError: null });
      } catch (error) {
        // DB write failures must roll back, leaving the durable SENDING marker intact.
        if (!(error instanceof SendFailure)) throw error;
        const nextAttemptAt = new Date(this.clock().getTime() + 60_000 * 2 ** (attempts - 1));
        const retry = error.kind === "retryable" && attempts < this.config.maxAttempts
          && nextAttemptAt.getTime() <= row.scheduledAt.getTime() + this.config.toleranceMs
          && nextAttemptAt < appointment.startDate;
        await finish({ ...common, status: retry ? "PENDING" : error.kind === "unknown" ? "UNKNOWN" : "FAILED",
          lastError: error.code, nextAttemptAt });
      }
    }, { timeout: 55_000, maxWait: 5_000 });
  }

  async receipts() {
    for (const adapter of this.adapter.adapters ?? [this.adapter]) await this.receiptsFor(adapter);
  }

  private async receiptsFor(adapter: MessagingAdapter) {
    if (!adapter.receipt) return;
    const now = this.clock();
    const due = await this.db.appointmentReminder.findMany({
      where: { status: { in: adapter.requestId ? ["ACCEPTED", "UNKNOWN"] : ["ACCEPTED"] }, provider: adapter.name,
        receiptCheckedAt: { lte: new Date(now.getTime() - 300_000) } },
      orderBy: [{ receiptCheckedAt: "asc" }, { id: "asc" }], take: this.config.batchSize,
    });
    for (const row of due) {
      // Reconcile unknown sends by their durable request ID, never POST again.
      const since = row.acceptedAt ?? row.scheduledAt;
      if (!row.providerMessageId || now.getTime() - since.getTime() > 7 * 86400_000) {
        await this.db.appointmentReminder.updateMany({ where: { id: row.id, status: row.status },
          data: { receiptCheckedAt: null, lastError: "DELIVERY_UNCONFIRMED" } });
        continue;
      }
      const taken = await this.db.appointmentReminder.updateMany({
        where: { id: row.id, status: row.status, receiptCheckedAt: row.receiptCheckedAt },
        data: { receiptCheckedAt: now },
      });
      if (!taken.count) continue;
      try {
        const result = await adapter.receipt(row.providerMessageId);
        await this.db.appointmentReminder.updateMany({ where: { id: row.id, status: row.status },
          data: { status: result.state, providerStatus: result.status, lastError: null, acceptedAt: row.acceptedAt ?? now,
            ...(result.state === "DELIVERED" ? { deliveredAt: this.clock() } : {}) } });
      } catch {
        // Read-only polling is safe to retry. Do not log provider payloads or phone numbers.
        await this.db.appointmentReminder.updateMany({ where: { id: row.id, status: row.status },
          data: { lastError: "RECEIPT_LOOKUP_FAILED" } });
      }
    }
  }

  async tick() {
    await this.recover();
    const claims = await this.claim();
    // Two active sends leave pool capacity for the durable send-intent write.
    for (let i = 0; i < claims.length; i += 2) {
      const results = await Promise.allSettled(claims.slice(i, i + 2).map((row) => this.dispatch(row)));
      results.forEach((result, offset) => {
        if (result.status === "rejected") console.error("[Appointment reminders] Dispatch interrupted", claims[i + offset].id);
      });
    }
    await this.receipts();
  }
}
