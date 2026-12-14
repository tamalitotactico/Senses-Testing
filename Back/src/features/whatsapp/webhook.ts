import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import express, { ErrorRequestHandler } from "express";
import { Prisma, PrismaClient, AppointmentReminder, WhatsAppStatusEvent } from "@prisma/client";
import { MetaWhatsAppConfig } from "./config";
import { patientPhoneE164 } from "../appointmentReminders/planning";

// Verifica la firma de Meta sobre los bytes originales del webhook.
export function validMetaSignature(body: Buffer, signature: string | undefined, secret: string) {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  const actual = Buffer.from(signature.slice(7), "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
function equalSecret(value: unknown, expected: string) {
  if (typeof value !== "string") return false;
  const actualBytes = Buffer.from(value), expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}
export function parseMetaStatuses(payload: any, config: MetaWhatsAppConfig): Prisma.WhatsAppStatusEventCreateManyInput[] {
  const events: Prisma.WhatsAppStatusEventCreateManyInput[] = [];
  if (payload?.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) return events;
  for (const entry of payload.entry) {
    if (entry?.id !== config.wabaId || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      const value = change?.value;
      if (change?.field !== "messages" || value?.metadata?.phone_number_id !== config.phoneNumberId || !Array.isArray(value.statuses)) continue;
      for (const status of value.statuses) {
        const phone = typeof status?.recipient_id === "string" ? patientPhoneE164(`+${status.recipient_id.replace(/^\+/, "")}`) : null;
        const seconds = typeof status?.timestamp === "string" && /^\d{1,11}$/.test(status.timestamp) ? Number(status.timestamp) : NaN;
        if (typeof status?.id !== "string" || !status.id.startsWith("wamid.") || status.id.length > 512 || !phone
          || !["sent", "delivered", "read", "failed"].includes(status.status) || !Number.isFinite(seconds)) continue;
        const callback = status.biz_opaque_callback_data;
        const reminderId = typeof callback === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(callback) ? callback : null;
        const errorCode = Number.isInteger(status.errors?.[0]?.code) ? status.errors[0].code : null;
        const eventKey = createHash("sha256").update(JSON.stringify([entry.id, config.phoneNumberId, status.id, status.status, seconds, phone, reminderId])).digest("hex");
        events.push({ eventKey, reminderId, providerMessageId: status.id, recipient: phone, status: status.status, occurredAt: new Date(seconds * 1000), errorCode });
      }
    }
  }
  return events;
}

export function createMetaWhatsAppWebhook(db: PrismaClient, config: MetaWhatsAppConfig | null) {
  const router = express.Router();
  router.use((_req, res, next) => { res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }); next(); });
  router.get("/", (req, res) => {
    if (!config?.webhookEnabled) { res.sendStatus(503); return; }
    if (req.query["hub.mode"] !== "subscribe" || !equalSecret(req.query["hub.verify_token"], config.verifyToken)
      || typeof req.query["hub.challenge"] !== "string" || !/^\d{1,100}$/.test(req.query["hub.challenge"])) { res.sendStatus(403); return; }
    res.status(200).type("text").send(req.query["hub.challenge"]);
  });
  router.post("/", express.raw({ type: "application/json", limit: "256kb", inflate: false }), async (req, res) => {
    if (!config?.webhookEnabled) { res.sendStatus(503); return; }
    if (!Buffer.isBuffer(req.body) || !validMetaSignature(req.body, req.get("x-hub-signature-256"), config.appSecret)) { res.sendStatus(401); return; }
    let payload;
    try { payload = JSON.parse(req.body.toString("utf8")); } catch { res.sendStatus(400); return; }
    try {
      const events = parseMetaStatuses(payload, config);
      if (events.length) await db.whatsAppStatusEvent.createMany({ data: events, skipDuplicates: true });
      // Persist only normalized receipt fields. Never store inbound chats, raw
      // payloads, names, tokens, or wait on the worker's reminder row locks.
      res.sendStatus(200);
    } catch { res.sendStatus(503); } // Meta can retry; no acknowledgement before commit.
  });
  const safeError: ErrorRequestHandler = (_err, _req, res, _next) => { res.sendStatus(400); };
  router.use(safeError);
  return router;
}

// Asocia recibos persistidos sin bloquear envíos activos ni degradar entregas.
export async function reconcileWhatsAppEvents(db: PrismaClient, batchSize = 25, now = new Date()) {
  const due = await db.whatsAppStatusEvent.findMany({ where: { processedAt: null, nextAttemptAt: { lte: now } },
    orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }], take: batchSize, select: { id: true } });
  for (const candidate of due) {
    await db.$transaction(async tx => {
      const [event] = await tx.$queryRaw<WhatsAppStatusEvent[]>`SELECT * FROM "WhatsAppStatusEvent"
        WHERE "id" = ${candidate.id} AND "processedAt" IS NULL AND "nextAttemptAt" <= ${now} FOR UPDATE SKIP LOCKED`;
      if (!event) return;
      const match = await tx.appointmentReminder.findFirst({ where: {
        provider: "meta_whatsapp", channel: "WHATSAPP",
        ...(event.reminderId ? { id: event.reminderId } : { providerMessageId: event.providerMessageId }),
      }, select: { id: true } });
      const locked = match ? await tx.$queryRaw<AppointmentReminder[]>`SELECT * FROM "AppointmentReminder" WHERE "id" = ${match.id} FOR UPDATE SKIP LOCKED` : [];
      const row = locked[0];
      if (!row || row.status === "CLAIMED" || row.status === "PENDING") {
        const expired = now.getTime() - event.receivedAt.getTime() > 7 * 86400_000;
        await tx.whatsAppStatusEvent.update({ where: { id: event.id }, data: { nextAttemptAt: new Date(now.getTime() + 60_000),
          ...(expired ? { processedAt: now, lastError: "UNMATCHED_AFTER_SEVEN_DAYS" } : {}) } });
        return;
      }
      const eligible = ["SENDING", "UNKNOWN", "ACCEPTED", "DELIVERED", "UNDELIVERABLE"].includes(row.status);
      if (!eligible || row.recipient !== event.recipient || (row.providerMessageId && row.providerMessageId !== event.providerMessageId)) {
        await tx.whatsAppStatusEvent.update({ where: { id: event.id }, data: { processedAt: now, lastError: "RECEIPT_BINDING_MISMATCH" } }); return;
      }
      const delivered = ["delivered", "read"].includes(event.status);
      // Positive delivery evidence is never downgraded by late sent/failed events.
      // Failure is terminal unless a subsequent delivery/read proves delivery.
      if (row.status !== "DELIVERED" && (row.status !== "UNDELIVERABLE" || delivered) || event.status === "read") {
        await tx.appointmentReminder.update({ where: { id: row.id }, data: {
          status: delivered ? "DELIVERED" : event.status === "failed" ? "UNDELIVERABLE" : "ACCEPTED",
          providerMessageId: event.providerMessageId, providerStatus: event.status, acceptedAt: row.acceptedAt ?? now,
          ...(delivered ? { deliveredAt: row.deliveredAt ?? now } : {}),
          lastError: event.status === "failed" ? `META_WHATSAPP_${event.errorCode ?? "FAILED"}` : null,
          claimToken: null, leaseUntil: null,
        } });
      }
      await tx.whatsAppStatusEvent.update({ where: { id: event.id }, data: { processedAt: now, lastError: null } });
    });
  }
}
