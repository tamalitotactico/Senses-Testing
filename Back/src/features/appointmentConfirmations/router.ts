import express, { RequestHandler, ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { ConfirmationConfig } from "./config";
import { AppointmentConfirmationService, ConfirmationResult, ConfirmationView } from "./service";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
function page(result: ConfirmationResult | "unavailable" | "limited", details?: ConfirmationView["details"]) {
  const text = { available: "¿Asistirás a tu cita?", confirmed: "Cita confirmada", already: "Ya confirmada",
    declined: "Registramos que no asistirás.", already_declined: "Ya registramos que no asistirás.",
    invalid: "Este enlace no está disponible o ha vencido.", unavailable: "No podemos procesar la solicitud en este momento.", limited: "Demasiadas solicitudes. Inténtalo más tarde." }[result];
  const date = details ? new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", dateStyle: "full" }).format(details.startDate) : "";
  const hour = (value: Date) => new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(value);
  const info = details ? '<dl><dt>Paciente</dt><dd>' + escapeHtml(details.patientName) + '</dd><dt>Fecha</dt><dd>' + escapeHtml(date) + '</dd><dt>Hora de Lima</dt><dd>' + hour(details.startDate) + ' – ' + hour(details.endDate) + '</dd><dt>Consultorio</dt><dd>' + escapeHtml(details.officeName) + '</dd></dl>' : "";
  // Only validated appointment logistics, never clinical details or reflected token.
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confirmar cita | Senses</title><style>body{margin:0;background:#f3f6f5;font:18px system-ui;color:#173b32}main{max-width:440px;margin:8vh auto;padding:32px 24px;background:white;border-radius:16px}h1{font-size:26px}dt{font-size:14px;color:#4a605b;margin-top:16px}dd{margin:4px 0;overflow-wrap:anywhere}button{width:100%;padding:16px;margin-top:12px;border:0;border-radius:8px;background:#176a54;color:white;font:inherit;cursor:pointer}button.secondary{background:white;color:#173b32;border:1px solid #647d75}button:focus-visible{outline:3px solid #173b32;outline-offset:4px}@media(max-width:500px){main{margin:5vh 16px}}</style></head><body><main><h1>Senses</h1>${info}<p role="status">${text}</p>${result === "available" ? '<form method="post"><button type="submit" name="decision" value="yes">Sí, confirmar asistencia</button><button class="secondary" type="submit" name="decision" value="no">No asistiré</button></form><p>Tu respuesta se registra una sola vez. Para cambiarla, comunícate con el centro.</p>' : ""}</main></body></html>`;
}
export function createConfirmationRouter(service: AppointmentConfirmationService, config: ConfirmationConfig | null) {
  // A sub-application isolates proxy trust from the authenticated API.
  const router = express();
  router.disable("x-powered-by");
  router.set("trust proxy", config?.trustedProxies ?? []);
  router.use((_req, res, next) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive", "Strict-Transport-Security": "max-age=31536000",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" });
    next();
  });
  router.use(rateLimit({ windowMs: 15 * 60_000, limit: config?.rateLimit ?? 60, standardHeaders: "draft-7", legacyHeaders: false,
    handler: (_req, res) => { res.status(429).type("html").send(page("limited")); } }));
  router.use(express.urlencoded({ extended: false, limit: "1kb", parameterLimit: 2 }));
  const handle: RequestHandler = async (req, res) => {
    if (!config) { res.status(503).type("html").send(page("unavailable")); return; }
    if (!req.secure) { res.status(400).type("html").send(page("invalid")); return; }
    if (req.method === "POST" && ((req.get("origin") && req.get("origin") !== config.baseUrl)
      || req.get("sec-fetch-site") === "cross-site")) {
      res.status(403).type("html").send(page("invalid")); return;
    }
    try {
      const token = String(req.params.token ?? "");
      if (req.method === "POST") {
        const decision = req.body?.decision;
        if (decision !== "yes" && decision !== "no") { res.status(400).type("html").send(page("invalid")); return; }
        const result = await service.confirm(token, decision);
        res.status(result === "invalid" ? 410 : 200).type("html").send(page(result));
      } else {
        const view = await service.inspectDetails(token);
        res.status(view.result === "invalid" ? 410 : 200).type("html").send(page(view.result, view.details));
      }
    } catch {
      // Never forward token-bearing requests/errors to the application's verbose logger.
      res.status(503).type("html").send(page("unavailable"));
    }
  };
  router.head("/:token", handle);
  router.get("/:token", handle);
  router.post("/:token", handle);
  router.use((_req, res) => { res.status(405).set("Allow", "GET, HEAD, POST").type("html").send(page("invalid")); });
  const safeError: ErrorRequestHandler = (_err, _req, res, _next) => { res.status(400).type("html").send(page("invalid")); };
  router.use(safeError);
  return router;
}
