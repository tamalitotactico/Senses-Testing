import { queryParam, stringSchema, type SwaggerModuleDoc } from "../../swagger/helpers";

export const whatsappDocs: SwaggerModuleDoc = {
  tag: "WhatsApp webhooks",
  description: "Optional WhatsApp delivery status webhooks.",
  endpoints: [
    {
      method: "get", path: "/webhooks/whatsapp", tag: "WhatsApp webhooks", secure: false,
      summary: "Meta webhook verification handshake",
      params: [queryParam("hub.mode", { type: "string", enum: ["subscribe"] }, true),
        queryParam("hub.verify_token", stringSchema("Configured Meta verification secret; never share or log"), true),
        queryParam("hub.challenge", { type: "string", pattern: "^\\d{1,100}$" }, true)],
      description: "Verifies the callback with Meta. Returns 503 when the webhook is disabled or unavailable.",
      responses: { "200": { description: "Plain-text challenge" }, "403": { description: "Invalid verification" }, "503": { description: "Meta not configured" } },
    },
    {
      method: "post", path: "/webhooks/whatsapp", tag: "WhatsApp webhooks", secure: false,
      summary: "Persist signed Meta delivery receipts",
      params: [{ name: "X-Hub-Signature-256", in: "header", required: true,
        schema: { type: "string", pattern: "^sha256=[a-fA-F0-9]{64}$" }, description: "HMAC-SHA256 of the exact request bytes" }],
      requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: true },
        example: { object: "whatsapp_business_account", entry: [{ id: "WABA_ID", changes: [{ field: "messages", value: {
          metadata: { phone_number_id: "PHONE_NUMBER_ID" }, statuses: [{ id: "wamid.EXAMPLE", recipient_id: "51987654321",
            status: "delivered", timestamp: "1788652800", biz_opaque_callback_data: "00000000-0000-4000-8000-000000000001" }],
        } }] }] } } } },
      description: "Receives signed delivery updates from Meta. Does not record appointment attendance. Returns 503 when the webhook is disabled or unavailable.",
      responses: { "200": { description: "Receipt persisted or unrelated event ignored" }, "400": { description: "Malformed or oversized body" }, "401": { description: "Missing or invalid signature" }, "503": { description: "Not configured or persistence failed; Meta should retry" } },
    },
  ],
};
