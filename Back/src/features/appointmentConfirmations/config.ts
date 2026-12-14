export type ConfirmationConfig = { baseUrl: string; secret: Buffer; rateLimit: number; trustedProxies: string[] };
export function confirmationConfig(source: NodeJS.ProcessEnv = process.env): ConfirmationConfig | null {
  const base = source.APPOINTMENT_CONFIRMATION_BASE_URL?.trim();
  const secret = source.APPOINTMENT_CONFIRMATION_SECRET?.trim();
  if (!base && !secret) return null;
  if (!base || !secret || !/^[a-f0-9]{64}$/i.test(secret)) {
    throw new Error("Configure APPOINTMENT_CONFIRMATION_BASE_URL and a dedicated 32-byte hex APPOINTMENT_CONFIRMATION_SECRET");
  }
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("APPOINTMENT_CONFIRMATION_BASE_URL must be an HTTPS origin without a path");
  }
  const limit = Number(source.APPOINTMENT_CONFIRMATION_RATE_LIMIT ?? 60);
  if (!Number.isInteger(limit) || limit < 1 || limit > 10000) throw new Error("Invalid APPOINTMENT_CONFIRMATION_RATE_LIMIT");
  const trustedProxies = source.APPOINTMENT_CONFIRMATION_TRUST_PROXY?.split(",").map(value => value.trim()).filter(Boolean) ?? [];
  if (trustedProxies.some(value => ["true", "false", "*", "0.0.0.0/0", "::/0"].includes(value))) throw new Error("Specify explicit trusted proxy IPs/CIDRs");
  return { baseUrl: url.origin, secret: Buffer.from(secret, "hex"), rateLimit: limit, trustedProxies };
}
