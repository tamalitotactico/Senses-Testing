import { MessagingAdapter, SendInput, SendResult, SendFailure, limaDate } from "../appointmentReminders/providers";
import { patientPhoneE164 } from "../appointmentReminders/planning";
import { MetaWhatsAppConfig } from "./config";

type Template = { id: string; name: string; language: string; status: string; category: string;
  message_send_ttl_seconds: number; parameter_format?: string;
  components: { type: string; text?: string; buttons?: { type: string; url?: string }[] }[] };

export class MetaWhatsAppAdapter implements MessagingAdapter {
  name = "meta_whatsapp";
  channels = ["WHATSAPP"] as const;
  constructor(readonly config: MetaWhatsAppConfig, private request: typeof fetch = fetch) {}

  async graph(path: string, init: RequestInit = {}): Promise<any> {
    try {
      const response = await this.request(`https://graph.facebook.com/${this.config.graphVersion}/${path}`, {
        ...init, headers: { Authorization: `Bearer ${this.config.accessToken}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000), redirect: "error",
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { error?: { code?: number } } | null;
        const code = error?.error?.code;
        // Retry only definite rejection; a timeout/5xx could have accepted the message.
        const limited = response.status === 429 || response.status === 400 && [4, 80007, 130429, 131056].includes(code ?? -1);
        const kind = limited ? "retryable" : response.status >= 400 && response.status < 500 && ![408, 409].includes(response.status) ? "permanent" : "unknown";
        throw new SendFailure(kind, Number.isInteger(code) ? `META_WHATSAPP_${code}` : `META_WHATSAPP_HTTP_${response.status}`);
      }
      return await response.json();
    } catch (error) {
      if (error instanceof SendFailure) throw error;
      throw new SendFailure("unknown", "META_WHATSAPP_NETWORK_OR_RESPONSE_ERROR");
    }
  }

  // Comprueba aprobación, variables, botón y TTL antes de usar la plantilla.
  async template(confirmed: boolean): Promise<Template> {
    const id = confirmed ? this.config.confirmedTemplateId : this.config.reminderTemplateId;
    let template: Template;
    try { template = await this.graph(`${id}?fields=id,name,language,status,category,components,parameter_format,message_send_ttl_seconds`); }
    catch (error) {
      if (error instanceof SendFailure && error.kind === "permanent") throw error;
      // This GET cannot send a message, so transport failures are safe to retry.
      throw new SendFailure("retryable", "META_TEMPLATE_LOOKUP_FAILED");
    }
    if (template?.id !== id || template.status !== "APPROVED" || template.category !== "UTILITY") throw new SendFailure("permanent", "META_TEMPLATE_NOT_APPROVED_UTILITY");
    if (!/^[a-z0-9_]+$/.test(template.name) || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(template.language)
      || (template.parameter_format && template.parameter_format !== "POSITIONAL") || !Array.isArray(template.components)) throw new SendFailure("permanent", "META_TEMPLATE_CONTRACT_MISMATCH");
    const body = template.components.filter(c => c.type === "BODY");
    const variables = body[0]?.text?.match(/{{[^}]+}}/g) ?? [];
    const buttons = template.components.filter(c => c.type === "BUTTONS");
    const supported = template.components.every(c => ["BODY", "BUTTONS", "FOOTER"].includes(c.type) && (c.type !== "FOOTER" || !c.text?.includes("{{")));
    if (!supported || body.length !== 1 || variables.length !== 1 || variables[0] !== "{{1}}"
      || (confirmed ? buttons.length !== 0 : buttons.length !== 1 || buttons[0].buttons?.length !== 1
        || buttons[0].buttons[0].type !== "URL" || buttons[0].buttons[0].url !== `${this.config.confirmationOrigin}/c/{{1}}`)) {
      throw new SendFailure("permanent", "META_TEMPLATE_CONTRACT_MISMATCH");
    }
    // Meta configures TTL on the TEMPLATE, not on each /messages POST. Never
    // silently use its 30-day default, or extend our remaining dispatch window.
    if (!Number.isInteger(template.message_send_ttl_seconds) || template.message_send_ttl_seconds < 30 || template.message_send_ttl_seconds > 900) throw new SendFailure("permanent", "META_TEMPLATE_TTL_REQUIRED_30_TO_900");
    return template;
  }

  async send(input: SendInput): Promise<SendResult> {
    if (input.channel !== "WHATSAPP") throw new SendFailure("permanent", "CHANNEL_NOT_SUPPORTED");
    if (!input.to.startsWith("+") || patientPhoneE164(input.to) !== input.to) throw new SendFailure("permanent", "INVALID_RECIPIENT_E164");
    let suffix: string | undefined;
    if (!input.attendanceConfirmed) {
      if (!input.confirmationUrl || input.confirmationExpiresAt?.getTime() !== input.startDate.getTime()) throw new SendFailure("permanent", "META_CONFIRMATION_LINK_REQUIRED");
      const prefix = `${this.config.confirmationOrigin}/c/`;
      suffix = input.confirmationUrl.startsWith(prefix) ? input.confirmationUrl.slice(prefix.length) : "";
      if (!/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/.test(suffix)) throw new SendFailure("permanent", "META_CONFIRMATION_LINK_INVALID");
    }
    const template = await this.template(!!input.attendanceConfirmed);
    const seconds = Math.floor((Math.min(input.expiresAt.getTime(), input.startDate.getTime()) - Date.now()) / 1000);
    if (!Number.isFinite(seconds) || seconds < template.message_send_ttl_seconds) throw new SendFailure("permanent", "OUTSIDE_SEND_WINDOW");
    const components: unknown[] = [{ type: "body", parameters: [{ type: "text", text: limaDate(input.startDate) }] }];
    if (suffix) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: suffix }] });
    const result = await this.graph(`${this.config.phoneNumberId}/messages`, { method: "POST", body: JSON.stringify({
      messaging_product: "whatsapp", recipient_type: "individual", to: input.to, type: "template",
      biz_opaque_callback_data: input.id,
      template: { name: template.name, language: { code: template.language }, components },
    }) });
    const id = result?.messages?.[0]?.id;
    if (typeof id !== "string" || !id.startsWith("wamid.")) throw new SendFailure("unknown", "META_WHATSAPP_INVALID_RESPONSE");
    return { state: "ACCEPTED", id, status: result.messages[0].message_status ?? "accepted" };
  }
}
