import "dotenv/config";
import { z } from "zod";
import { AppError } from "../../common/utils/AppError";

export const EMAIL_TIMEOUT_MS = 10_000;

export function emailConfiguration() {
  const transport = process.env.EMAIL_TRANSPORT?.trim() ||
    (process.env.NODE_ENV === "production" ? "brevo" : "smtp");
  const from = process.env.EMAIL_FROM_ADDRESS?.trim() ||
    (transport === "smtp" ? process.env.GMAIL_USER?.trim() : "");
  const name = process.env.EMAIL_FROM_NAME?.trim() || "Senses Psicólogos";
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const smtpUser = process.env.GMAIL_USER?.trim();
  const smtpPass = process.env.GMAIL_PASS?.replace(/\s/g, "");
  if (!["smtp", "brevo"].includes(transport) ||
      !z.string().email().safeParse(from).success || /[\r\n]/.test(name) ||
      (transport === "brevo" && (!apiKey || /[\r\n]/.test(apiKey))) ||
      (transport === "smtp" && (!smtpUser || !smtpPass))) {
    throw new AppError("Configura el transporte y remitente de correo en el backend", 503);
  }
  return { transport, from: from!, name, apiKey, smtpUser, smtpPass };
}

export function activationFrontendUrl() {
  const configured = process.env.FRONTEND_URL?.trim();
  const isProduction = process.env.NODE_ENV === "production";
  try {
    const url = new URL(configured || (isProduction ? "" : "http://localhost:5173"));
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash || url.pathname !== "/" ||
        (isProduction && (url.protocol !== "https:" ||
          /^(localhost|127\.|\[?::1\]?)/i.test(url.hostname)))) throw new Error();
    return url.origin;
  } catch {
    throw new AppError("Configura FRONTEND_URL con el origen del frontend; en producción debe ser HTTPS", 503);
  }
}
