export type MetaWhatsAppConfig = {
  accessToken: string; phoneNumberId: string; wabaId: string; graphVersion: string;
  appSecret: string; verifyToken: string; reminderTemplateId: string; confirmedTemplateId: string;
  confirmationOrigin: string; webhookEnabled: boolean;
};
export function metaWhatsAppConfig(source: NodeJS.ProcessEnv = process.env): MetaWhatsAppConfig {
  const required = (key: string) => { const value = source[key]?.trim(); if (!value) throw new Error(`Missing ${key}`); return value; };
  const numeric = (key: string) => { const value = required(key); if (!/^\d+$/.test(value)) throw new Error(`Invalid ${key}`); return value; };
  const graphVersion = source.META_WHATSAPP_GRAPH_VERSION ?? "v25.0";
  if (!/^v\d+\.0$/.test(graphVersion)) throw new Error("Invalid META_WHATSAPP_GRAPH_VERSION");
  const confirmationOrigin = new URL(required("APPOINTMENT_CONFIRMATION_BASE_URL"));
  if (confirmationOrigin.protocol !== "https:" || confirmationOrigin.pathname !== "/" || confirmationOrigin.search || confirmationOrigin.hash || confirmationOrigin.username || confirmationOrigin.password) throw new Error("Invalid confirmation HTTPS origin");
  // El modo sólo envío no necesita secretos para recibir estados de entrega.
  const webhookSetting = source.META_WHATSAPP_WEBHOOK_ENABLED ?? "true";
  if (!["true", "false"].includes(webhookSetting)) throw new Error("Invalid META_WHATSAPP_WEBHOOK_ENABLED");
  const webhookEnabled = webhookSetting === "true";
  const appSecret = webhookEnabled ? required("META_WHATSAPP_APP_SECRET") : "";
  const verifyToken = webhookEnabled ? required("META_WHATSAPP_WEBHOOK_VERIFY_TOKEN") : "";
  if (webhookEnabled && (appSecret.length < 16 || verifyToken.length < 16)) throw new Error("Meta webhook secrets must have at least 16 characters");
  return { accessToken: required("META_WHATSAPP_ACCESS_TOKEN"), phoneNumberId: numeric("META_WHATSAPP_PHONE_NUMBER_ID"),
    wabaId: webhookEnabled ? numeric("META_WHATSAPP_WABA_ID") : "", graphVersion, appSecret, verifyToken, webhookEnabled,
    reminderTemplateId: numeric("META_WHATSAPP_REMINDER_TEMPLATE_ID"), confirmedTemplateId: numeric("META_WHATSAPP_CONFIRMED_TEMPLATE_ID"),
    confirmationOrigin: confirmationOrigin.origin };
}
// "smsgate_meta" es un valor antiguo (el SMS fue retirado) que ahora equivale a "meta".
export const usesMetaWhatsApp = (provider = process.env.APPOINTMENT_REMINDERS_PROVIDER) => ["meta", "smsgate_meta"].includes(provider ?? "");

let configurationWarningShown = false;
// WhatsApp es opcional: su configuración nunca debe impedir iniciar la API.
export function optionalMetaWhatsAppConfig(source: NodeJS.ProcessEnv = process.env): MetaWhatsAppConfig | null {
  if (source.META_WHATSAPP_ENABLED !== "true") return null;
  try { return metaWhatsAppConfig(source); }
  catch {
    if (!configurationWarningShown) {
      console.warn("[WhatsApp] Omitido: configuración incompleta o inválida. El backend continúa.");
      configurationWarningShown = true;
    }
    return null;
  }
}
