import cron, { ScheduledTask } from "node-cron";
import prisma from "../../lib/prisma";
import { reminderConfig } from "./config";
import { createMessagingAdapter } from "./providers";
import { ReminderWorker } from "./worker";
import { confirmationConfig } from "../appointmentConfirmations/config";
import { reconcileWhatsAppEvents } from "../whatsapp/webhook";
import { optionalMetaWhatsAppConfig, usesMetaWhatsApp } from "../whatsapp/config";

let task: ScheduledTask | undefined;
// Inicializa una sola tarea por proceso cuando la configuración la habilita.
export function startAppointmentReminderScheduler() {
  if (task) return task;
  const config = reminderConfig();
  if (!config.enabled) return;
  const adapter = createMessagingAdapter(config.provider);
  const confirmation = adapter.channels?.length === 0 ? null : confirmationConfig();
  if (config.provider !== "simulation" && adapter.channels?.length !== 0 && !confirmation) throw new Error("Configure appointment confirmation HTTPS origin and secret before enabling real reminders");
  const worker = new ReminderWorker(prisma, adapter, config, undefined, confirmation);
  const reconcileWhatsApp = usesMetaWhatsApp(config.provider) && optionalMetaWhatsAppConfig()?.webhookEnabled;
  task = cron.schedule("* * * * *", async () => {
    try { await worker.tick(); if (reconcileWhatsApp) await reconcileWhatsAppEvents(prisma, config.batchSize); }
    catch { console.error("[Appointment reminders] Tick failed; check database availability"); }
  }, { timezone: "UTC", noOverlap: true, name: "appointment-reminders" });
  console.info(`[Appointment reminders] Enabled (${config.provider})`);
  return task;
}
