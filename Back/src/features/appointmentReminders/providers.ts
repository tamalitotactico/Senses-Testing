import { AppointmentReminderChannel } from "@prisma/client";
import { MetaWhatsAppAdapter } from "../whatsapp/adapter";
import { optionalMetaWhatsAppConfig } from "../whatsapp/config";

export type SendInput = {
  id: string; channel: AppointmentReminderChannel; to: string; startDate: Date;
  /** Dispatch/queue window, NOT confirmation expiry. */
  expiresAt: Date;
  /** Contract for approved Meta WhatsApp templates. */
  confirmationUrl?: string;
  confirmationExpiresAt?: Date;
  attendanceConfirmed?: boolean;
};
export type SendResult = { state: "SIMULATED" | "ACCEPTED"; id?: string; status: string };
export interface MessagingAdapter {
  name: string;
  channels?: readonly AppointmentReminderChannel[];
  adapters?: readonly MessagingAdapter[];
  forChannel?(channel: AppointmentReminderChannel): MessagingAdapter | undefined;
  requestId?(id: string): string;
  send(input: SendInput): Promise<SendResult>;
  receipt?(id: string): Promise<{ status: string; state: "ACCEPTED" | "DELIVERED" | "UNDELIVERABLE" }>;
}
export class SendFailure extends Error {
  constructor(public kind: "retryable" | "permanent" | "unknown", public code: string) { super(code); }
}
export function limaDate(date: Date) {
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date);
}
export class SimulationAdapter implements MessagingAdapter {
  name = "simulation";
  async send(_input: SendInput): Promise<SendResult> { return { state: "SIMULATED", status: "simulated" }; }
}

export function createMessagingAdapter(provider: string): MessagingAdapter {
  if (provider === "simulation") return new SimulationAdapter();
  if (provider === "meta") {
    const config = optionalMetaWhatsAppConfig();
    const adapters: MessagingAdapter[] = config ? [new MetaWhatsAppAdapter(config)] : [];
    return new ChannelMessagingAdapter(adapters);
  }
  throw new Error("Unsupported messaging provider");
}

export class ChannelMessagingAdapter implements MessagingAdapter {
  name = "channels";
  channels: AppointmentReminderChannel[];
  constructor(readonly adapters: readonly MessagingAdapter[]) {
    this.channels = adapters.flatMap(adapter => [...(adapter.channels ?? [])]);
    if (new Set(this.channels).size !== this.channels.length) throw new Error("Multiple adapters for the same channel");
  }
  forChannel(channel: AppointmentReminderChannel) { return this.adapters.find(adapter => adapter.channels?.includes(channel)); }
  async send(input: SendInput) {
    const adapter = this.forChannel(input.channel);
    if (!adapter) throw new SendFailure("permanent", "CHANNEL_NOT_SUPPORTED");
    return adapter.send(input);
  }
}
