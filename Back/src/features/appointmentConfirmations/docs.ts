import { pathParam, stringSchema, type SwaggerModuleDoc } from "../../swagger/helpers";
const tag = "Appointment confirmations";
const html = (description: string) => ({ description, content: { "text/html": { schema: { type: "string" } } } });
export const appointmentConfirmationDocs: SwaggerModuleDoc = {
  tag,
  description: "Public appointment attendance links.",
  endpoints: (["get", "head", "post"] as const).map(method => ({
    method, path: "/c/{token}", tag, secure: false,
    summary: method === "post" ? "Record attendance choice once" : "Inspect confirmation link without consuming it",
    description: method === "post"
      ? "Records yes or no once, before the appointment starts. Repeated responses do not change the decision. A negative response does not cancel the appointment."
      : "Shows the patient's name, appointment time in Lima and office without recording attendance. The link expires when the appointment starts.",
    requestBody: method === "post" ? { required: true, content: { "application/x-www-form-urlencoded": { schema: { type: "object", required: ["decision"], properties: { decision: { type: "string", enum: ["yes", "no"] } } } } } } : undefined,
    params: [pathParam("token", stringSchema("Opaque one-use confirmation token from the WhatsApp reminder; never log it"))],
    responses: { "200": html("Button, confirmation success, or Ya confirmada; HEAD has no body"),
      "400": html("HTTPS required or malformed request"), "403": html("Cross-origin POST rejected"),
      "410": html("Invalid, expired or revoked link"), "429": html("Rate limit exceeded; Retry-After included"),
      "503": html("Service not configured or temporarily unavailable") },
  })),
};
