import { authDocs } from "../auth/docs";
import { appointmentDocs } from "../features/appointment/docs";
import { appointmentConfirmationDocs } from "../features/appointmentConfirmations/docs";
import { whatsappDocs } from "../features/whatsapp/docs";
import { patientsDocs } from "../features/patients/docs";
import { patientIntakeCatalogDocs } from "../features/patientIntakeCatalog/docs";
import { accountingDocs } from "../features/accounting/docs";
import { userLookupDocs } from "../features/users/docs";
import { selectorCatalogDocs } from "../features/locations/docs";
import { suggestionDocs } from "../features/suggestions/docs";
import { attendanceDocs } from "../features/attendance/docs";
import { dashboardDocs } from "../features/dashboard/docs";
import {
  buildPaths,
  dateTimeSchema,
  integerSchema,
  jsonResponse,
  objectSchema,
  ref,
  stringSchema,
  type SwaggerModuleDoc,
} from "./helpers";

const docs: SwaggerModuleDoc[] = [
  authDocs,
  appointmentDocs,
  appointmentConfirmationDocs,
  whatsappDocs,
  patientsDocs,
  patientIntakeCatalogDocs,
  accountingDocs,
  userLookupDocs,
  selectorCatalogDocs,
  suggestionDocs,
  attendanceDocs,
  dashboardDocs,
];

const endpoints = docs.flatMap((doc) => doc.endpoints);
const schemas = docs.reduce<Record<string, Record<string, unknown>>>(
  (acc, doc) => ({
    ...acc,
    ...(doc.schemas ?? {}),
  }),
  {}
);

const components = {
  securitySchemes: {
    bearerAuth: {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
    },
  },
  responses: {
    BadRequest: jsonResponse("Bad request", ref("ErrorResponse")),
    Unauthorized: jsonResponse("Missing or invalid token", ref("ErrorResponse")),
    NotFound: jsonResponse("Resource not found", ref("ErrorResponse")),
    InternalServerError: jsonResponse("Internal server error", ref("ErrorResponse")),
  },
  schemas: {
    ErrorResponse: objectSchema({
      status: stringSchema(),
      message: stringSchema(),
      statusCode: integerSchema(undefined, 100),
      errors: {},
      path: stringSchema(),
      timestamp: dateTimeSchema(),
    }),
    ...schemas,
  },
};

export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "Senses Backend API",
    version: "1.0.0",
    description:
      "Documentación de la API de Senses. Los IDs de los ejemplos son ilustrativos: reemplazarlos por registros existentes antes de ejecutar solicitudes. La configuración de recordatorios, asistencia y WhatsApp se describe en sus secciones correspondientes.",
  },
  servers: [
    {
      url: "http://localhost:5000",
      description: "Local development server",
    },
  ],
  tags: docs.map(({ tag, description }) => ({ name: tag, ...(description ? { description } : {}) })),
  components,
  paths: buildPaths(endpoints),
};
