import {
  arrayOf,
  dateTimeSchema,
  integerSchema,
  jsonResponse,
  numberSchema,
  objectSchema,
  queryParam,
  ref,
  secureEndpoint,
  stringSchema,
  uuidSchema,
  type SwaggerModuleDoc,
} from "../../swagger/helpers";

const tag = "Dashboard (Analíticas Admin)";
const access = "**Acceso:** ADMIN. ";

const locationParam = queryParam(
  "locationId",
  uuidSchema(),
  false,
  "Filtra las métricas por sede. Si se omite, se consideran todas las sedes."
);
const rangeParams = [
  queryParam("from", dateTimeSchema(), false, "Inicio del periodo (ISO 8601)"),
  queryParam("to", dateTimeSchema(), false, "Fin del periodo (ISO 8601)"),
];

const errors = {
  "400": { $ref: "#/components/responses/BadRequest" },
  "401": { $ref: "#/components/responses/Unauthorized" },
  "403": jsonResponse("El rol efectivo no es ADMIN", objectSchema({ message: stringSchema() })),
  "404": jsonResponse("La sede indicada no existe", ref("ErrorResponse")),
};

const countResponse = jsonResponse("Conteo", objectSchema({ count: integerSchema(undefined, 0) }));

const countEndpoint = (path: string, summary: string, description: string) =>
  secureEndpoint("get", path, tag, summary, {
    description: access + description,
    params: [locationParam],
    responses: { ...errors, "200": countResponse },
  });

export const dashboardDocs: SwaggerModuleDoc = {
  tag,
  description: "HU29 · Métricas del panel de administración con filtro opcional por sede (`locationId`).",
  endpoints: [
    countEndpoint("/api/v1/dashboard/psychologists", "Total de psicólogos activos", "Con `locationId` cuenta psicólogos con horario de trabajo en algún consultorio de la sede."),
    countEndpoint("/api/v1/dashboard/patients", "Total de pacientes activos", "Con `locationId` cuenta pacientes con al menos una cita en un consultorio de la sede."),
    secureEndpoint("get", "/api/v1/dashboard/total-hours", tag, "Horas de atención del mes actual", {
      description: access + "Suma la duración de citas no canceladas del mes; con `locationId` solo las de la sede.",
      params: [locationParam],
      responses: {
        ...errors,
        "200": jsonResponse("Horas y número de citas", objectSchema({ hours: numberSchema(undefined, 0), appointmentsCount: integerSchema(undefined, 0) })),
      },
    }),
    countEndpoint("/api/v1/dashboard/social-cases-month", "Casos sociales del mes actual", "Citas SOCIAL no canceladas del mes; con `locationId` solo las de la sede."),
    countEndpoint("/api/v1/dashboard/active-internals", "Total de internos activos", "Con `locationId` cuenta internos con horario de trabajo en algún consultorio de la sede."),
    countEndpoint("/api/v1/dashboard/social-cases", "Total de casos sociales", "Citas SOCIAL no canceladas; con `locationId` solo las de la sede."),
    countEndpoint("/api/v1/dashboard/particular-cases", "Total de casos particulares", "Citas PARTICULAR no canceladas; con `locationId` solo las de la sede."),
    secureEndpoint("get", "/api/v1/dashboard/patients-age-groups", tag, "Pacientes por grupo de edad", {
      description: access + "Con `locationId` agrupa solo pacientes con al menos una cita en la sede.",
      params: [locationParam],
      responses: {
        ...errors,
        "200": jsonResponse("Grupos de edad", arrayOf(objectSchema({ range: stringSchema(), value: integerSchema(undefined, 0) }))),
      },
    }),
    secureEndpoint("get", "/api/v1/dashboard/psychologists-with-patients", tag, "Psicólogos con número de pacientes", {
      description: access + "Pacientes distintos por psicólogo en el periodo (por defecto, mes actual); con `locationId` solo citas de la sede.",
      params: [locationParam, ...rangeParams],
      responses: {
        ...errors,
        "200": jsonResponse("Psicólogos", arrayOf(objectSchema({ id: uuidSchema(), name: stringSchema(), patientNumber: integerSchema(undefined, 0) }))),
      },
    }),
    secureEndpoint("get", "/api/v1/dashboard/appointments-by-weekday", tag, "Citas por día de la semana", {
      description: access + "Citas no canceladas por día (por defecto, semana actual); con `locationId` solo citas de la sede.",
      params: [locationParam, ...rangeParams],
      responses: {
        ...errors,
        "200": jsonResponse("Citas por día", arrayOf(objectSchema({ day: stringSchema(), appointments: integerSchema(undefined, 0) }))),
      },
    }),
  ],
};
