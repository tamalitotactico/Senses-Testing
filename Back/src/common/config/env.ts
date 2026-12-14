import "dotenv/config";

const DEFAULT_CORS_ORIGINS = ["http://localhost:5173", "https://app.sensespsicologos.com", "https://senses-frontend-five.vercel.app"];

const corsOrigins = () => {
  const origins = process.env.CORS_ORIGINS?.split(",").map(value => value.trim()).filter(Boolean) ?? [];
  if (origins.some(value => value === "*")) throw new Error("Specify explicit CORS_ORIGINS");
  return origins.length > 0 ? origins : DEFAULT_CORS_ORIGINS;
};

const googleAuthWorkspaceDomains = () => {
  const domains = (process.env.GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS ?? "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+edu\.pe$/;
  if (domains.some(domain => domain !== "*.edu.pe" && !domainPattern.test(domain))) {
    throw new Error("Invalid GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS: use *.edu.pe or exact institutional domains such as unsa.edu.pe, without @ or URLs");
  }
  return [...new Set(domains)];
};

// Proxies delante de la API (Render agrega uno y define RENDER=true). Sin esto,
// express-rate-limit ve la IP del proxy y todos los usuarios comparten el límite.
const trustProxyHops = () => {
  const raw = process.env.TRUST_PROXY_HOPS?.trim();
  if (!raw) return process.env.RENDER === "true" ? 1 : 0;
  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 0 || hops > 5) {
    throw new Error("Invalid TRUST_PROXY_HOPS: use the number of proxies in front of the API (0-5)");
  }
  return hops;
};

// Claves HMAC de Cloud Storage (Interoperabilidad) para usar el bucket fuera de
// Google Cloud. Ambas o ninguna.
const gcsHmacCredentials = () => {
  const accessKey = process.env.GCS_HMAC_ACCESS_KEY?.trim() || undefined;
  const secret = process.env.GCS_HMAC_SECRET?.trim() || undefined;
  if (Boolean(accessKey) !== Boolean(secret)) {
    throw new Error("Configure both GCS_HMAC_ACCESS_KEY and GCS_HMAC_SECRET, or neither");
  }
  return { accessKey, secret };
};

const gcsHmac = gcsHmacCredentials();

export const env = {
  gmailUser: process.env.GMAIL_USER!,
  gmailPass: process.env.GMAIL_PASS!,
  nodeEnv: process.env.NODE_ENV || "development",
  isDev: process.env.NODE_ENV !== "production",
  FRONTEND_URL: process.env.FRONTEND_URL || "http://localhost:5173",
  BUCKET_NAME: process.env.BUCKET_NAME!,
  USE_GOOGLE_DRIVE_FOR_INVENTORY: process.env.USE_GOOGLE_DRIVE_FOR_INVENTORY === "true",
  GOOGLE_DRIVE_FOLDER_ID: process.env.GOOGLE_DRIVE_FOLDER_ID,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_AUTH_CLIENT_ID: process.env.GOOGLE_AUTH_CLIENT_ID?.trim(),
  GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS: googleAuthWorkspaceDomains(),
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  GOOGLE_REFRESH_TOKEN: process.env.GOOGLE_REFRESH_TOKEN,
  GOOGLE_DRIVE_PATIENTS_FOLDER_ID: process.env.GOOGLE_DRIVE_PATIENTS_FOLDER_ID,
  corsOrigins: corsOrigins(),
  TRUST_PROXY_HOPS: trustProxyHops(),
  GCS_HMAC_ACCESS_KEY: gcsHmac.accessKey,
  GCS_HMAC_SECRET: gcsHmac.secret,
};
