import nodemailer from "nodemailer";
import { emailConfiguration, EMAIL_TIMEOUT_MS } from "./config";
import { EmailPayload } from "./types";

// Provider errors can contain recipients or tokens; expose sanitized codes only.
export class EmailDeliveryError extends Error {
  constructor(public readonly code: string) {
    super(`Email delivery failed (${code})`);
  }
}

export async function sendEmail(payload: EmailPayload, idempotencyKey?: string) {
  const config = emailConfiguration();
  if (config.transport === "smtp") {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: config.smtpUser, pass: config.smtpPass },
      connectionTimeout: EMAIL_TIMEOUT_MS,
      greetingTimeout: EMAIL_TIMEOUT_MS,
      socketTimeout: EMAIL_TIMEOUT_MS,
    });
    try {
      return await transporter.sendMail({ from: { name: config.name, address: config.from }, ...payload });
    } catch {
      throw new EmailDeliveryError("SMTP_UNAVAILABLE");
    } finally {
      transporter.close();
    }
  }

  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": config.apiKey!, "Content-Type": "application/json", Accept: "application/json" },
      signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
      body: JSON.stringify({
        sender: { email: config.from, name: config.name },
        to: [{ email: payload.to }], subject: payload.subject,
        ...(payload.html ? { htmlContent: payload.html } : { textContent: payload.text }),
        ...(idempotencyKey ? { headers: { idempotencyKey } } : {}),
      }),
    });
    const body = await response.json().catch(() => ({})) as { messageId?: unknown; code?: unknown };
    // Brevo remembers idempotency keys for 30 minutes. A prior accepted request
    // may have lost its response; acknowledge its duplicate on retry.
    if (response.status === 400 && idempotencyKey && body.code === "duplicate_parameter") {
      return { messageId: "already-accepted" };
    }
    if (!response.ok) throw new EmailDeliveryError(`BREVO_HTTP_${response.status}`);
    if (typeof body.messageId !== "string" || !body.messageId) throw new EmailDeliveryError("BREVO_INVALID_RESPONSE");
    return { messageId: body.messageId };
  } catch (error) {
    if (error instanceof EmailDeliveryError) throw error;
    throw new EmailDeliveryError("BREVO_UNAVAILABLE");
  }
}
