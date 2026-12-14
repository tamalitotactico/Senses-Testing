import {
  SuggestionArea,
  SuggestionChannel,
  SuggestionClosureReason,
  SuggestionHistoryEvent,
  SuggestionImportance,
  SuggestionPriority,
  SuggestionRecordType,
  SuggestionRespondentType,
  SuggestionStatus,
} from "@prisma/client";
import {
  arrayOf, booleanSchema, dateTimeSchema, enumSchema, integerSchema,
  jsonBody, jsonResponse, objectSchema, pathParam, queryParam, ref,
  secureEndpoint, stringSchema, uuidSchema,
  type SchemaObject, type SwaggerModuleDoc,
} from "../../swagger/helpers";
import {
  suggestionCatalogs, SUGGESTION_CHANNELS, SUGGESTION_LIMITS, SUGGESTION_RESPONDENT_TYPES,
} from "./constants/catalogs";
import { suggestionReportEndpoint, suggestionReportSchemas } from "./reports/docs";

const tag = "Suggestions";
const path = "/api/v1/suggestions";
const strictObject = (properties: Record<string, SchemaObject>, required: string[] = []) => ({
  ...objectSchema(properties, required), additionalProperties: false,
});
const nullable = (schema: SchemaObject): SchemaObject => ({
  ...schema, nullable: true,
  ...(Array.isArray(schema.enum) ? { enum: [...schema.enum, null] } : {}),
});
const optionalText = (maxLength: number, description = "") => nullable({
  type: "string", maxLength,
  description: description + " Se aplica trim; omitido, null o vacío se guarda como null.",
});
const recordType = enumSchema(Object.values(SuggestionRecordType));
const area = enumSchema(Object.values(SuggestionArea));
const importance = enumSchema(Object.values(SuggestionImportance));
const respondentType = enumSchema([...SUGGESTION_RESPONDENT_TYPES], "Procedencia del personal. OTHER corresponde a otro personal de SENSES.");
const storedRespondentType = enumSchema(Object.values(SuggestionRespondentType), "Puede incluir valores históricos que ya no se admiten en formularios ni filtros.");
const priority = enumSchema(Object.values(SuggestionPriority));
const channel = enumSchema([...SUGGESTION_CHANNELS]);
const storedChannel = enumSchema(Object.values(SuggestionChannel), "Puede incluir canales históricos que ya no reciben envíos ni se ofrecen como filtros.");
const closureReason = enumSchema(Object.values(SuggestionClosureReason));
const openStatuses = [
  SuggestionStatus.NEW, SuggestionStatus.IN_ANALYSIS,
  SuggestionStatus.ACTION_PLANNED, SuggestionStatus.FOLLOW_UP,
];
const status = enumSchema([...openStatuses, SuggestionStatus.CLOSED]);
const historicalStatus = enumSchema(Object.values(SuggestionStatus),
  "Incluye READ, IN_REVIEW y ARCHIVED únicamente para interpretar el historial legado.");
const dateTime = dateTimeSchema();
const expectedVersion = { type: "integer", minimum: 1, maximum: 2147483647 };
const resultScore = { type: "integer", enum: [1, 2, 3], description: "1: No mejoró. 2: Mejoró parcialmente. 3: Mejoró significativamente." };
const person = strictObject({ id: uuidSchema(), firstName: stringSchema(), lastName: stringSchema() }, ["id", "firstName", "lastName"]);
const errorResponses = {
  "400": jsonResponse("Datos inválidos; errors contiene path y message por campo", ref("SuggestionError")),
  "500": jsonResponse("Error interno sin información del mensaje ni del remitente", ref("SuggestionError")),
  "401": jsonResponse("JWT ausente/inválido o usuario inactivo/no verificado", ref("SuggestionError")),
  "403": jsonResponse("El rol efectivo no está autorizado, o falta seleccionar un rol", ref("SuggestionError")),
};
const writeErrors = {
  "413": jsonResponse("Cuerpo superior a 64 KB", ref("SuggestionError")),
  "415": jsonResponse("Se requiere application/json y una codificación admitida", ref("SuggestionError")),
};
const managementErrors = {
  ...errorResponses, ...writeErrors,
  "404": jsonResponse("Sugerencia no encontrada", ref("SuggestionError")),
  "409": jsonResponse("Versión desactualizada o una operación incompatible con el estado actual", ref("SuggestionError")),
};
const managementDescription = "Solo HR con ese rol efectivo seleccionado. expectedVersion es obligatorio; los cambios y su historial se guardan en una transacción. Una versión antigua produce 409, incluso si el valor solicitado ya coincide. Los registros cerrados solo permiten reabrirse mediante PATCH /{id} con status=IN_ANALYSIS. ";

const receiptProperties = {
  id: uuidSchema(),
  code: {
    type: "string", example: "SUG-2026-008",
    description: "Prefijo SUG/OBS/REC/SIT según tipo, año de America/Lima y número autoincremental global de al menos tres dígitos. No se reinicia al cambiar de año y puede tener saltos. Los códigos anteriores a la migración se conservan, incluidos los históricos BUZ.",
  },
  status, createdAt: dateTime,
};
const listProperties = {
  ...receiptProperties,
  recordType, area, areaOther: nullable(stringSchema()), channel: storedChannel,
  message: stringSchema(), perceivedImportance: nullable(importance),
  respondentType: storedRespondentType, respondentTypeOther: nullable(stringSchema()),
  isAnonymous: booleanSchema(), priority: nullable(priority), responsible: nullable(stringSchema()),
  isRecurrent: nullable(booleanSchema("Solo OBSERVATION/IMPROVEMENT_NEEDED. null: sin evaluar; false: no recurrente.")),
  version: integerSchema(), updatedAt: dateTime,
};
const historyProperties = {
  id: uuidSchema(), fromStatus: historicalStatus, toStatus: historicalStatus,
  version: integerSchema(), createdAt: dateTime,
  event: enumSchema(Object.values(SuggestionHistoryEvent)),
  details: {
    type: "object", nullable: true, additionalProperties: true,
    description: "Datos del evento de gestión, según event. Permiten conservar cambios y cierres anteriores; nunca contienen la identidad del remitente anónimo.",
  },
  changedBy: nullable(person),
};
const actionProperties = {
  id: uuidSchema(), action: stringSchema(), responsible: nullable(stringSchema()),
  dueDate: nullable(dateTimeSchema("Fecha del plazo almacenada sin hora; se serializa como YYYY-MM-DDT00:00:00.000Z.")),
  expectedEvidence: nullable(stringSchema()), createdAt: dateTime,
  implementedAt: nullable(dateTimeSchema("Momento en que HR acredita la implementación, fijado por servidor; no es una fecha histórica declarada.")),
  implementationEvidence: nullable(stringSchema("Evidencia real; independiente de expectedEvidence.")),
  resultScore: nullable(resultScore),
};
const detailProperties = {
  ...listProperties,
  improvementProposal: nullable(stringSchema()),
  contactConsent: booleanSchema(), contactName: nullable(stringSchema()),
  contactPhone: nullable(stringSchema("Celular normalizado a E.164, si fue proporcionado.")),
  contactConsentAt: nullable(dateTime), authorId: nullable(uuidSchema()), author: nullable(person),
  resultScore: nullable(resultScore), closureReason: nullable(closureReason),
  closureJustification: nullable(stringSchema()), closedAt: nullable(dateTime),
  actions: arrayOf(ref("SuggestionAction")), history: arrayOf(ref("SuggestionStatusHistory")),
};
const createProperties = {
  respondentType,
  respondentTypeOther: optionalText(SUGGESTION_LIMITS.otherMax, "Obligatorio y no vacío cuando respondentType=OTHER; no enviar texto con otra procedencia."),
  recordType, area,
  areaOther: optionalText(SUGGESTION_LIMITS.otherMax, "Obligatorio y no vacío cuando area=OTHER; no enviar texto con otra área."),
  message: {
    type: "string", minLength: SUGGESTION_LIMITS.messageMin, maxLength: SUGGESTION_LIMITS.messageMax,
    description: "Descripción obligatoria en texto plano. La longitud se valida después de trim.",
  },
  improvementProposal: optionalText(SUGGESTION_LIMITS.improvementProposalMax),
  contactConsent: booleanSchema("Decisión obligatoria: false significa anónimo; true permite guardar el contacto indicado. Debe ser booleano JSON."),
  contactName: optionalText(SUGGESTION_LIMITS.contactNameMax, "Nombre declarado en el formulario; opcional al aceptar contacto, no se completa desde el perfil."),
  contactPhone: optionalText(SUGGESTION_LIMITS.contactPhoneInputMax, "Opcional al aceptar contacto. Admite celular peruano nacional (987 654 321) o número internacional con +, válido y sin extensión; se normaliza a E.164."),
  perceivedImportance: importance,
};
const createRequired = ["respondentType", "recordType", "area", "message", "contactConsent", "perceivedImportance"];
const createDescription = "Objeto estricto para sugerencias del personal de SENSES. No admite category, isAnonymous, authorId, channel, status, prioridad ni fechas calculadas. respondentType y los datos de contacto los declara quien completa el formulario. Solo admite PSYCHOLOGIST, PSYCHOLOGIST_IN_TRAINING, ADMINISTRATIVE_STAFF y OTHER (otro personal); no se reciben formularios de pacientes ni acompañantes. isAnonymous se deriva de !contactConsent. Con contactConsent=false, contactName/contactPhone solo admiten omisión, null o texto vacío; no se guarda usuario ni contacto. Con consentimiento, nombre y celular siguen siendo opcionales. OTHER exige su texto complementario. ";
const anonymousExample = {
  respondentType: "ADMINISTRATIVE_STAFF", recordType: "SUGGESTION", area: "ORGANIZATION",
  message: "Sugiero centralizar los cambios de horario.", improvementProposal: "Usar un registro único de cambios.",
  contactConsent: false, perceivedImportance: "MEDIUM",
};
const optionList = arrayOf(strictObject({ value: stringSchema(), label: stringSchema() }, ["value", "label"]));
const formCatalogProperties = {
  formNotice: stringSchema(),
  ...Object.fromEntries(["recordTypes", "areas", "perceivedImportances", "respondentTypes"].map((key) => [key, optionList])),
  fields: { type: "object", description: "Tipos, obligatoriedad, catálogos, límites y condiciones de los campos del formulario." },
  derivedFields: { type: "object", description: "Anonimato, código, canal, identidad y fechas resueltos en el servidor." },
  contactRules: { type: "object", description: "Reglas de consentimiento, contacto opcional y anonimato." },
  limits: { type: "object", additionalProperties: { type: "integer" } },
};

const suggestionFilterParams = [
  queryParam("q", { type: "string", minLength: 1, maxLength: SUGGESTION_LIMITS.searchMax }),
  queryParam("status", status), queryParam("recordType", recordType), queryParam("area", area),
  queryParam("priority", enumSchema([...Object.values(SuggestionPriority), "UNASSIGNED"])),
  queryParam("channel", channel), queryParam("respondentType", respondentType),
  queryParam("perceivedImportance", importance),
  queryParam("isAnonymous", enumSchema(["true", "false"], "Booleano representado como cadena en la URL.")),
  queryParam("dateFrom", dateTimeSchema("Ejemplo: 2026-10-01T00:00:00-05:00")),
  queryParam("dateTo", dateTimeSchema("Mayor o igual que dateFrom")),
];

export const suggestionDocs: SwaggerModuleDoc = {
  tag,
  description: "Buzón del personal de SENSES gestionado exclusivamente por HR. PSYCHOLOGIST, ADMISSION y CASHIER envían desde el sistema; HR transcribe fichas físicas del personal. Todas las operaciones requieren JWT y un rol efectivo autorizado. Solo HR consulta bandeja, detalle y reportes filtrados JSON/PDF/Excel. Gestión con recurrencia y resultados individuales de acciones. Todas las respuestas llevan Cache-Control: no-store.",
  endpoints: [
    secureEndpoint("get", path + "/catalogs", tag, "Consultar opciones de formulario y gestión", {
      description: "Acceso: PSYCHOLOGIST, ADMISSION, CASHIER y HR con el rol efectivo seleccionado. Catálogo único de constantes: opciones y reglas del formulario del personal, aviso obligatorio, estados, prioridades, canales SYSTEM y PHYSICAL_FORM, criterios de cierre y filtros. No consulta registros ni expone datos personales; conocer estas opciones no habilita acceso a la bandeja ni a operaciones de gestión.",
      responses: { "200": jsonResponse("Catálogos del buzón", ref("SuggestionCatalogs")), ...errorResponses },
    }),
    secureEndpoint("post", path, tag, "Registrar un formulario del personal o transcribir su ficha física", {
      description: "Acceso: PSYCHOLOGIST, ADMISSION, CASHIER y HR con el rol efectivo seleccionado. " + createDescription + "Para PSYCHOLOGIST, ADMISSION y CASHIER, el servidor asigna SYSTEM y exige perceivedImportance; si acepta contacto, authorId corresponde a la cuenta autenticada. Para HR, asigna PHYSICAL_FORM y perceivedImportance puede omitirse o ser null; no atribuye la autoría al gestor, pero el historial identifica a HR como transcriptor. El canal nunca se recibe en el cuerpo. La fecha de recepción es la del registro en el sistema. No recibe adjuntos. Crea NEW y versión 1. La constancia no habilita lectura para el remitente.",
      requestBody: jsonBody("CreateAuthenticatedSuggestion"),
      responses: { "201": jsonResponse("Constancia sin identidad ni contacto", ref("SuggestionReceipt")), ...errorResponses, ...writeErrors },
    }),
    secureEndpoint("get", path, tag, "Consultar bandeja de Recursos Humanos", {
      description: "Solo HR. Filtros combinables; q busca por código o descripción sin distinguir mayúsculas. priority=UNASSIGNED selecciona registros sin prioridad. Orden por createdAt descendente e id descendente. dateFrom/dateTo son ISO 8601 con zona horaria y límites inclusivos; dateFrom no puede superar dateTo. page/take deben ser enteros positivos y el desplazamiento no puede superar 2147483647. No modifica estados.",
      params: [
        queryParam("page", { type: "integer", minimum: 1, maximum: 2147483647, default: 1 }),
        queryParam("take", { type: "integer", minimum: 1, maximum: SUGGESTION_LIMITS.pageSizeMax, default: 20 }),
        ...suggestionFilterParams,
      ],
      responses: { "200": jsonResponse("Bandeja paginada sin datos de contacto", ref("SuggestionPage")), ...errorResponses },
    }),
    suggestionReportEndpoint(suggestionFilterParams),
    secureEndpoint("get", path + "/{id}", tag, "Leer detalle, acciones e historial", {
      description: "Solo HR. Leer no modifica el estado. Los envíos anónimos conservan authorId/author y contacto nulos. El historial identifica a los gestores; no al remitente anónimo. El cierre vigente se distingue de los cierres anteriores conservados en el historial. La migración cambia los estados actuales READ, IN_REVIEW y ARCHIVED a IN_ANALYSIS, conservando esos valores originales en su historial; no inventa una resolución ni una fecha de cierre.",
      params: [pathParam("id")],
      responses: { "200": jsonResponse("Detalle del registro", ref("SuggestionDetail")), ...errorResponses, "404": managementErrors["404"] },
    }),
    secureEndpoint("patch", path + "/{id}", tag, "Actualizar clasificación, estado, cierre o reapertura", {
      description: managementDescription + "Envíe al menos priority, responsible, status o isRecurrent. isRecurrent=true/false solo se admite en OBSERVATION/IMPROVEMENT_NEEDED; null restablece sin evaluar. null quita prioridad o responsable; los campos omitidos se conservan. El responsable es texto, no una asignación de permisos. Los estados admitidos son NEW, IN_ANALYSIS, ACTION_PLANNED, FOLLOW_UP y CLOSED; READ, IN_REVIEW y ARCHIVED solo se conservan en el historial legado. Para cerrar envíe status=CLOSED, resultScore de 1 a 3 y closureReason; ADMINISTRATIVE exige closureJustification no vacía. Los campos de cierre solo se aceptan junto con status=CLOSED, incluso si se envían como null. La fecha de cierre la fija el servidor. Para reabrir un registro CLOSED envíe status=IN_ANALYSIS; se limpian resultScore, closureReason, closureJustification y closedAt vigentes, conservando el cierre anterior en el historial. Puede cambiar prioridad, responsable y recurrencia en esa misma reapertura o al cerrar; todos los cambios se aplican y auditan juntos en un solo evento. Reabrir conserva las implementaciones y resultados de acciones individuales. Cualquier otro intento de modificar un registro cerrado devuelve 409. Un cambio a valores ya vigentes en un registro abierto no incrementa versión ni duplica historial.",
      params: [pathParam("id")],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: ref("UpdateSuggestion"),
            examples: {
              classification: { summary: "Clasificar y asignar responsable", value: { expectedVersion: 1, priority: "HIGH", responsible: "Admisión", status: "IN_ANALYSIS" } },
              recurrence: { summary: "Evaluar recurrencia de una observación", value: { expectedVersion: 2, isRecurrent: true } },
              close: { summary: "Cerrar con resultado", value: { expectedVersion: 4, status: "CLOSED", resultScore: 3, closureReason: "RESOLVED" } },
              administrativeClosure: { summary: "Cierre administrativo justificado", value: { expectedVersion: 4, status: "CLOSED", resultScore: 1, closureReason: "ADMINISTRATIVE", closureJustification: "El caso se continuará en el procedimiento institucional correspondiente." } },
              reopen: { summary: "Reabrir y actualizar responsable", value: { expectedVersion: 5, status: "IN_ANALYSIS", responsible: "Recursos Humanos" } },
            },
          },
        },
      },
      responses: { "200": jsonResponse("Detalle actualizado o sin cambios", ref("SuggestionDetail")), ...managementErrors },
    }),
    secureEndpoint("post", path + "/{id}/actions", tag, "Agregar una acción al plan", {
      description: managementDescription + "Solo action es obligatorio además de expectedVersion. Responsable, plazo y evidencia esperada son opcionales; evidencia es texto, no un archivo. Si el registro está en NEW o IN_ANALYSIS, pasa a ACTION_PLANNED. Agregar una acción en FOLLOW_UP no retrocede el estado.",
      params: [pathParam("id")], requestBody: jsonBody("CreateSuggestionAction"),
      responses: { "201": jsonResponse("Detalle con la acción agregada", ref("SuggestionDetail")), ...managementErrors },
    }),
    secureEndpoint("patch", path + "/{id}/actions/{actionId}", tag, "Acreditar implementación y medir resultado de una acción", {
      description: managementDescription + "expectedVersion pertenece al caso. Al menos un cambio de implemented, implementationEvidence o resultScore. implemented=true por primera vez exige evidencia real no vacía (trim, 1..2000), fija implementedAt y admite resultado null. En una acción implementada puede corregir evidencia o resultado; omitir implemented o reenviar true conserva la fecha. No permite borrar evidencia mientras siga implementada. implemented=false retira la acreditación y limpia fecha/evidencia/resultado; no acepta evidencia ni resultado no nulos. Acción no implementada no admite evidencia/resultado no nulos sin implemented=true. Resultado individual 1=No mejoró, 2=Mejoró parcialmente, 3=Mejoró significativamente. No cambia estado ni cierra el caso; no edita texto, responsable, plazo o evidencia esperada. CLOSED requiere reapertura (409); acción de otro caso: 404; UUID inválido: 400. Guarda un evento ACTION_UPDATED con antes/después, actionId y gestor. No-op vigente conserva fecha/versión/historial. Gestiones concurrentes con la misma versión: un cambio efectivo triunfa y el otro recibe 409; todo revierte en caso de fallo.",
      params: [pathParam("id"), pathParam("actionId")], requestBody: jsonBody("UpdateSuggestionAction"),
      responses: { "200": jsonResponse("Detalle actualizado o sin cambios", ref("SuggestionDetail")), ...managementErrors },
    }),
  ],
  schemas: {
    ...suggestionReportSchemas,
    CreateSuggestion: {
      ...strictObject(createProperties, createRequired), description: createDescription, example: anonymousExample,
    },
    CreatePhysicalSuggestion: {
      ...strictObject({ ...createProperties, perceivedImportance: nullable(importance) }, createRequired.filter((field) => field !== "perceivedImportance")),
      description: createDescription + "La importancia percibida puede omitirse o enviarse como null en una ficha física.",
      example: { ...anonymousExample, perceivedImportance: null },
    },
    CreateAuthenticatedSuggestion: {
      anyOf: [ref("CreateSuggestion"), ref("CreatePhysicalSuggestion")],
      description: "Mismo formulario y endpoint. El rol efectivo determina la validación: HR transcribe una ficha física y puede omitir perceivedImportance o enviarla como null; PSYCHOLOGIST, ADMISSION y CASHIER envían desde el sistema y deben indicar LOW, MEDIUM o HIGH. No admite channel: lo determina el servidor.",
      example: anonymousExample,
    },
    UpdateSuggestion: {
      ...strictObject({
        expectedVersion, priority: nullable(priority), responsible: optionalText(SUGGESTION_LIMITS.responsibleMax), status,
        isRecurrent: nullable(booleanSchema("Solo observaciones/situaciones de mejora. null significa sin evaluar.")),
        resultScore, closureReason,
        closureJustification: optionalText(SUGGESTION_LIMITS.closureJustificationMax, "Solo con status=CLOSED; obligatoria y no vacía para ADMINISTRATIVE."),
      }, ["expectedVersion"]),
      anyOf: [{ required: ["priority"] }, { required: ["responsible"] }, { required: ["status"] }, { required: ["isRecurrent"] }],
      oneOf: [
        {
          properties: { status: enumSchema(openStatuses) },
          not: { anyOf: [{ required: ["resultScore"] }, { required: ["closureReason"] }, { required: ["closureJustification"] }] },
        },
        {
          properties: { status: { enum: ["CLOSED"] } },
          required: ["status", "resultScore", "closureReason"],
          oneOf: [
            { properties: { closureReason: { enum: ["ADMINISTRATIVE"] }, closureJustification: { type: "string", minLength: 1, pattern: "\\S" } }, required: ["closureJustification"] },
            { properties: { closureReason: { enum: ["RESOLVED", "PARTIALLY_RESOLVED", "UNRESOLVED"] } } },
          ],
        },
      ],
      description: "Objeto estricto con al menos un cambio de prioridad, responsable, estado o recurrencia. Los campos de cierre solo se admiten cuando status=CLOSED. Un registro cerrado solo admite status=IN_ANALYSIS para reabrirse; prioridad, responsable y recurrencia pueden actualizarse en esa misma petición o al cerrar. Recurrencia no nula en tipos diferentes de OBSERVATION/IMPROVEMENT_NEEDED devuelve 400. El estado actual y expectedVersion se verifican de forma atómica.",
      example: { expectedVersion: 1, priority: "HIGH", responsible: "Admisión", status: "IN_ANALYSIS" },
    },
    CreateSuggestionAction: {
      ...strictObject({
        expectedVersion, action: { type: "string", minLength: 1, maxLength: SUGGESTION_LIMITS.actionMax, description: "Se aplica trim antes de validar." },
        responsible: optionalText(SUGGESTION_LIMITS.responsibleMax),
        dueDate: nullable({ type: "string", format: "date", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Fecha calendario válida YYYY-MM-DD, sin hora ni zona horaria; omitida/null significa sin plazo." }),
        expectedEvidence: optionalText(SUGGESTION_LIMITS.expectedEvidenceMax),
      }, ["expectedVersion", "action"]),
      example: { expectedVersion: 2, action: "Revisar el protocolo de aviso", responsible: "Admisión", dueDate: "2026-10-30", expectedEvidence: "Protocolo actualizado" },
    },
    UpdateSuggestionAction: {
      ...strictObject({
        expectedVersion, implemented: booleanSchema(),
        implementationEvidence: nullable({ type: "string", minLength: 1, maxLength: SUGGESTION_LIMITS.implementationEvidenceMax, pattern: "\\S", description: "Texto real con trim. No puede retirarse de una acción implementada." }),
        resultScore: nullable(resultScore),
      }, ["expectedVersion"]),
      anyOf: [{ required: ["implemented"] }, { required: ["implementationEvidence"] }, { required: ["resultScore"] }],
      description: "Objeto estricto. Las reglas condicionales de implementación se validan con el estado actual dentro de la transacción. No recibe implementedAt. implemented=false solo admite evidencia/resultado omitidos o null.",
      example: { expectedVersion: 3, implemented: true, implementationEvidence: "Se verificó el procedimiento actualizado.", resultScore: 3 },
    },
    SuggestionReceipt: strictObject({ ...receiptProperties, status: { type: "string", enum: ["NEW"] } }, Object.keys(receiptProperties)),
    SuggestionListItem: strictObject(listProperties, Object.keys(listProperties)),
    SuggestionDetail: strictObject(detailProperties, Object.keys(detailProperties)),
    SuggestionAction: strictObject(actionProperties, Object.keys(actionProperties)),
    SuggestionStatusHistory: strictObject(historyProperties, Object.keys(historyProperties)),
    SuggestionPage: strictObject({
      data: arrayOf(ref("SuggestionListItem")),
      meta: strictObject({ page: integerSchema(), take: integerSchema(), total: integerSchema(undefined, 0), totalPages: integerSchema(undefined, 0) }, ["page", "take", "total", "totalPages"]),
    }, ["data", "meta"]),
    SuggestionError: strictObject({
      status: { type: "string", enum: ["error"] }, message: stringSchema(),
      errors: arrayOf(strictObject({ path: stringSchema(), message: stringSchema() }, ["path", "message"])),
    }, ["status", "message"]),
    SuggestionCatalogs: {
      ...strictObject({
        ...formCatalogProperties,
        ...Object.fromEntries(["statuses", "priorities", "channels", "closureReasons"].map((key) => [key, optionList])),
        resultScores: arrayOf(strictObject({ value: { type: "integer", enum: [1, 2, 3] }, label: stringSchema() }, ["value", "label"])),
        managementFields: { type: "object", description: "Contrato de clasificación, acciones, resultado, cierre y reapertura." },
        physicalForm: { type: "object", description: "Excepciones del formulario físico, incluida importancia opcional." },
        actionTrackingFields: { type: "object", description: "Acreditación y resultado de cada acción; operación exclusiva de HR." },
        report: { type: "object", description: "Formatos, filtros sin paginación, periodo, zona y límites de reportes exclusivos HR." },
        filters: { type: "object", description: "Filtros y reglas para consultar la bandeja de RR. HH." },
      }, Object.keys(suggestionCatalogs)),
      example: suggestionCatalogs,
    },
  },
};
