/**
 * Precarga del BACKEND DE PRUEBAS (se inyecta con NODE_OPTIONS="--require ...").
 *
 * No modifica ningún archivo de Back/. Solo en el proceso que levanta Playwright:
 *
 *  1. Reemplaza el paquete "googleapis" por un Google Drive EN MEMORIA:
 *     - las subidas no necesitan credenciales reales ni ensucian el Drive del equipo;
 *     - cada archivo subido y cada permiso otorgado quedan registrados para que los
 *       tests verifiquen QUÉ se almacenó (formato, tamaño, carpeta, permisos públicos).
 *     La respuesta imita el contrato real de Drive v3 (files.create con
 *     fields "id, webViewLink" devuelve https://drive.google.com/file/d/<id>/view?usp=drivesdk).
 *
 *  2. Expone endpoints de inspección bajo /__test__/drive-mock/ (solo existen aquí):
 *     GET  /__test__/drive-mock/health        -> { ok: true }  (marca de backend de pruebas)
 *     GET  /__test__/drive-mock/state         -> { files, permissions }
 *     GET  /__test__/drive-mock/files/:id     -> contenido binario almacenado
 *     POST /__test__/drive-mock/reset         -> limpia el estado
 *     POST /__test__/drive-mock/fail?on=1|0   -> la próxima subida falla (simula caída de Drive)
 *
 *  3. Google Identity SIMULADO (HU-0025, "Continuar con Google"):
 *     - Genera una llave RSA de pruebas y la publica como el certificado de Google que usa
 *       "google-auth-library" (solo se reemplaza la DESCARGA de certificados). El resto de la
 *       librería es la real: verifica firma, emisor, audiencia, iat/exp y el backend aplica
 *       sus propias reglas (nonce, email_verified, dominios, vinculación).
 *     - POST /__test__/google-identity/token  { claims, header? } -> { credential } (ID token RS256)
 *     - GET  /__test__/google-identity/health -> { ok, kid, clientId, allowedDomains, corsOrigins }
 *     - GET  /__test__/google-identity/state  -> { certFetches } (cuántas veces el backend verificó un token)
 *
 *  5. Correo SIMULADO: "nodemailer" guarda cada envío en memoria (no sale nada a internet).
 *     GET  /__test__/mail/outbox -> [{ to, subject, html, text, at }]   POST /__test__/mail/reset
 *
 *  4. Límite de intentos por prueba: "express-rate-limit" usa como clave el encabezado
 *     "x-qa-rate-key" SOLO si la petición lo trae; sin él, la clave sigue siendo la IP (lo real).
 *     Así cada prueba de HU-0025 tiene su propia ventana de 60 intentos y no bloquea al resto.
 */
const Module = require("module");
const http = require("http");
const crypto = require("crypto");

const state = { files: [], permissions: [], failNext: false };
const blobs = new Map();

const readStream = async (body) => {
  if (Buffer.isBuffer(body)) return body;
  const chunks = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
};

const fakeDrive = () => ({
  files: {
    async create({ requestBody = {}, media = {}, fields } = {}) {
      if (state.failNext) {
        state.failNext = false;
        const error = new Error("Simulated Google Drive outage (test)");
        error.code = 503;
        throw error;
      }
      const buffer = media.body ? await readStream(media.body) : Buffer.alloc(0);
      const id = crypto.randomUUID().replace(/-/g, "");
      blobs.set(id, buffer);
      state.files.push({
        id,
        name: requestBody.name,
        parents: requestBody.parents ?? null,
        mimeType: media.mimeType ?? requestBody.mimeType ?? null,
        size: buffer.length,
        fields: fields ?? null,
        createdAt: new Date().toISOString(),
      });
      return {
        data: {
          id,
          webViewLink: `https://drive.google.com/file/d/${id}/view?usp=drivesdk`,
          webContentLink: `https://drive.google.com/uc?id=${id}&export=download`,
        },
      };
    },
    async delete({ fileId } = {}) {
      blobs.delete(fileId);
      state.files = state.files.filter((file) => file.id !== fileId);
      return { data: {} };
    },
    async get({ fileId } = {}) {
      const file = state.files.find((f) => f.id === fileId);
      if (!file) {
        const error = new Error("File not found");
        error.code = 404;
        throw error;
      }
      return { data: file };
    },
  },
  permissions: {
    async create({ fileId, requestBody = {} } = {}) {
      state.permissions.push({ fileId, ...requestBody, createdAt: new Date().toISOString() });
      return { data: { id: `perm-${state.permissions.length}` } };
    },
  },
});

class FakeOAuth2 {
  constructor(...args) {
    this.args = args;
  }
  setCredentials(credentials) {
    this.credentials = credentials;
  }
}
class FakeGoogleAuth {
  constructor(options) {
    this.options = options;
  }
}

const fakeGoogleapis = {
  google: {
    drive: () => fakeDrive(),
    auth: { OAuth2: FakeOAuth2, GoogleAuth: FakeGoogleAuth },
  },
};

// --- Google Identity simulado (HU-0025) ------------------------------------------
const GOOGLE_PREFIX = "/__test__/google-identity";
const googleKid = "senses-qa-google-key";
const googleKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const googlePublicPem = googleKeys.publicKey.export({ type: "spki", format: "pem" });
const googleState = { certFetches: 0 };

const patchGoogleAuth = (library) => {
  const proto = library && library.OAuth2Client && library.OAuth2Client.prototype;
  if (!proto || proto.__sensesQaPatched) return library;
  proto.getFederatedSignonCertsAsync = async function qaGoogleCerts() {
    googleState.certFetches += 1;
    return { certs: { [googleKid]: googlePublicPem }, format: "PEM" };
  };
  proto.__sensesQaPatched = true;
  return library;
};

const b64url = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const signGoogleToken = (claims, header = {}) => {
  const head = { alg: "RS256", kid: googleKid, typ: "JWT", ...header };
  const signingInput = `${b64url(head)}.${b64url(claims)}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(signingInput), googleKeys.privateKey).toString("base64url");
  return `${signingInput}.${signature}`;
};

const readJsonBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        resolve({});
      }
    });
  });

const handleGoogleRoute = async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname.slice(GOOGLE_PREFIX.length) || "/";
  if (req.method === "GET" && path === "/health") {
    return sendJson(res, 200, {
      ok: true,
      kid: googleKid,
      clientId: process.env.GOOGLE_AUTH_CLIENT_ID ?? null,
      allowedDomains: process.env.GOOGLE_AUTH_ALLOWED_WORKSPACE_DOMAINS ?? null,
      corsOrigins: process.env.CORS_ORIGINS ?? null,
    });
  }
  if (req.method === "GET" && path === "/state") return sendJson(res, 200, googleState);
  if (req.method === "POST" && path === "/token") {
    const body = await readJsonBody(req);
    return sendJson(res, 200, { credential: signGoogleToken(body.claims ?? {}, body.header ?? {}) });
  }
  return sendJson(res, 404, { message: "unknown test route" });
};

// --- Límite de intentos con clave por prueba ------------------------------------
const patchRateLimit = (library) => {
  if (!library || typeof library.rateLimit !== "function" || library.__sensesQaPatched) return library;
  const original = library.rateLimit;
  const wrapped = (options = {}) => {
    const fallback = options.keyGenerator ?? ((request) => library.ipKeyGenerator(request.ip));
    return original({
      ...options,
      keyGenerator: (request, response) => {
        const qaKey = request.headers["x-qa-rate-key"];
        return typeof qaKey === "string" && qaKey ? `qa:${qaKey}` : fallback(request, response);
      },
    });
  };
  return { ...library, rateLimit: wrapped, default: wrapped, __sensesQaPatched: true };
};

// --- Correo simulado ---------------------------------------------------------------
const MAIL_PREFIX = "/__test__/mail";
const outbox = [];
const fakeNodemailer = {
  createTransport: () => ({
    sendMail: async (mail) => {
      outbox.push({ to: mail.to, subject: mail.subject, html: mail.html ?? null, text: mail.text ?? null, at: new Date().toISOString() });
      return { messageId: `qa-${outbox.length}@senses.test`, accepted: [mail.to] };
    },
    close: () => undefined,
    verify: async () => true,
  }),
};
const handleMailRoute = (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname.slice(MAIL_PREFIX.length) || "/";
  if (req.method === "GET" && path === "/outbox") return sendJson(res, 200, outbox);
  if (req.method === "POST" && path === "/reset") {
    outbox.length = 0;
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 404, { message: "unknown test route" });
};

let patchedRateLimit;
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === "googleapis") return fakeGoogleapis;
  if (request === "nodemailer") return { ...fakeNodemailer, default: fakeNodemailer };
  if (request === "google-auth-library") return patchGoogleAuth(originalLoad.call(this, request, parent, isMain));
  if (request === "express-rate-limit") {
    return (patchedRateLimit ??= patchRateLimit(originalLoad.call(this, request, parent, isMain)));
  }
  return originalLoad.call(this, request, parent, isMain);
};

// --- Almacenamiento local de archivos (cloudStorage fuera de producción) -------
// Back reemplazó Google Drive por uploadBufferToCloudStorage: fuera de producción escribe en
// <cwd>/uploads/<carpeta>/<timestamp>-<nombre>.<ext>. Se intercepta esa escritura para registrar el
// archivo en el mismo estado de inspección (sin dejar archivos en Back/) y simular fallas.
const fs = require("fs");
const pathLib = require("path");
const MIME_POR_EXT = { webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", pdf: "application/pdf" };
const enUploads = (ruta) => {
  const rel = pathLib.relative(pathLib.join(process.cwd(), "uploads"), String(ruta));
  return rel && !rel.startsWith("..") && !pathLib.isAbsolute(rel) ? rel.split(pathLib.sep).join("/") : null;
};
const originalWriteFileSync = fs.writeFileSync;
fs.writeFileSync = function qaWriteFileSync(ruta, data, ...rest) {
  const rel = enUploads(ruta);
  if (!rel) return originalWriteFileSync.call(this, ruta, data, ...rest);
  if (state.failNext) {
    state.failNext = false;
    throw new Error("QA: almacenamiento no disponible");
  }
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const id = crypto.randomBytes(8).toString("hex");
  const name = pathLib.posix.basename(rel);
  const folder = pathLib.posix.dirname(rel);
  blobs.set(id, buffer);
  state.files.push({ id, name, parents: [folder], mimeType: MIME_POR_EXT[name.split(".").pop().toLowerCase()] ?? null, size: buffer.length, path: rel });
};
const originalMkdirSync = fs.mkdirSync;
fs.mkdirSync = function qaMkdirSync(ruta, ...rest) {
  if (enUploads(ruta) !== null || pathLib.resolve(String(ruta)) === pathLib.join(process.cwd(), "uploads")) return undefined;
  return originalMkdirSync.call(this, ruta, ...rest);
};

// --- Endpoints de inspección ---------------------------------------------------
const PREFIX = "/__test__/drive-mock";

const sendJson = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

const handleTestRoute = (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname.slice(PREFIX.length) || "/";

  if (req.method === "GET" && path === "/health") return sendJson(res, 200, { ok: true });
  if (req.method === "GET" && path === "/state") {
    return sendJson(res, 200, { files: state.files, permissions: state.permissions });
  }
  if (req.method === "POST" && path === "/reset") {
    state.files = [];
    state.permissions = [];
    state.failNext = false;
    blobs.clear();
    return sendJson(res, 200, { ok: true });
  }
  if (req.method === "POST" && path === "/fail") {
    state.failNext = url.searchParams.get("on") !== "0";
    return sendJson(res, 200, { failNext: state.failNext });
  }
  const fileMatch = path.match(/^\/files\/([a-zA-Z0-9]+)$/);
  if (req.method === "GET" && fileMatch) {
    const blob = blobs.get(fileMatch[1]);
    if (!blob) return sendJson(res, 404, { message: "not found" });
    const file = state.files.find((f) => f.id === fileMatch[1]);
    res.writeHead(200, { "Content-Type": file?.mimeType ?? "application/octet-stream" });
    return res.end(blob);
  }
  return sendJson(res, 404, { message: "unknown test route" });
};

const originalCreateServer = http.createServer;
http.createServer = function patchedCreateServer(...args) {
  const handlerIndex = args.findIndex((arg) => typeof arg === "function");
  if (handlerIndex >= 0) {
    const handler = args[handlerIndex];
    args[handlerIndex] = function testAwareHandler(req, res) {
      if (req.url && req.url.startsWith(PREFIX)) return handleTestRoute(req, res);
      if (req.url && req.url.startsWith(GOOGLE_PREFIX)) return void handleGoogleRoute(req, res);
      if (req.url && req.url.startsWith(MAIL_PREFIX)) return handleMailRoute(req, res);
      return handler.call(this, req, res);
    };
  }
  return originalCreateServer.apply(this, args);
};
