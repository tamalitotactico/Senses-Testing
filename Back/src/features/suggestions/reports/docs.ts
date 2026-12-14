import { SuggestionArea, SuggestionImportance, SuggestionPriority, SuggestionRecordType } from "@prisma/client";
import {
  arrayOf, binaryResponse, booleanSchema, dateTimeSchema, enumSchema, integerSchema,
  jsonResponse, objectSchema, queryParam, ref, secureEndpoint, stringSchema,
  type ParameterObject, type SchemaObject,
} from "../../../swagger/helpers";
import { SUGGESTION_CHANNELS, SUGGESTION_REPORT_LIMITS, SUGGESTION_RESPONDENT_TYPES } from "../constants/catalogs";

const strict = (properties: Record<string, SchemaObject>, required = Object.keys(properties)): SchemaObject => ({
  ...objectSchema(properties, required), additionalProperties: false,
});
const count = (description?: string) => integerSchema(description, 0);
const nullableNumber = (description: string, maximum?: number): SchemaObject => ({
  type: "number", nullable: true, minimum: 0, ...(maximum === undefined ? {} : { maximum }), description,
});
const percent = (description: string) => nullableNumber(description + " Redondeado a 2 decimales; null si denominador=0.", 100);
const nullableDate = { ...dateTimeSchema(), nullable: true };
const groupProperties = {
  value: stringSchema("Valor de catálogo; UNASSIGNED para prioridad nula. Valores retirados se etiquetan como históricos."),
  label: stringSchema(), count: count(), percentage: percent("100 * count / denominador del grupo."),
};
const actionCounts = {
  registeredActionCount: count("Todas las acciones de los casos filtrados; no equivale a implementadas."),
  implementedActionCount: count("Acciones con implementedAt registrado."),
  evaluatedActionCount: count("Acciones implementadas con resultScore 1, 2 o 3."),
  significantImprovementActionCount: count("Acciones implementadas con resultScore=3."),
};
const metrics = {
  receivedCount: count("N: total de casos que cumplen todos los filtros; sin paginación."),
  attendedCount: count("Casos con primera salida histórica de NEW, incluso si volvieron a NEW. Legado sin evento y estado actual distinto de NEW se cuenta con fecha desconocida."),
  attendedPercentage: percent("100 * attendedCount / receivedCount."),
  closedCount: count("Estado vigente CLOSED; excluye casos reabiertos."),
  closedPercentage: percent("100 * closedCount / receivedCount."),
  openCount: count("receivedCount - closedCount."),
  averageResponseDays: nullableNumber("Media de primera salida histórica de NEW menos recepción / 86400000. Solo fechas válidas; null sin muestra; 2 decimales."),
  averageClosureDays: nullableNumber("Media de closedAt vigente menos recepción / 86400000 para CLOSED; null sin muestra; 2 decimales."),
  highOrCriticalCount: count("Todos los tipos con prioridad HR HIGH o CRITICAL."),
  highOrCriticalObservationCount: count("Alta/crítica de OBSERVATION o IMPROVEMENT_NEEDED."),
  recurrentObservationCount: count("OBSERVATION/IMPROVEMENT_NEEDED con isRecurrent=true."),
  recurrenceUnassessedCount: count("OBSERVATION/IMPROVEMENT_NEEDED con isRecurrent=null; no equivale a false."),
  ...actionCounts,
  significantImprovementActionPercentage: percent("100 * significantImprovementActionCount / evaluatedActionCount."),
  implementedUnevaluatedActionCount: count("implementedActionCount - evaluatedActionCount."),
  unrecordedImplementationActionCount: count("registeredActionCount - implementedActionCount; no afirma que nunca se ejecutaron."),
  unassignedResponsibleCount: count("Casos abiertos sin responsable no vacío tras trim; solo conteo."),
};

export const suggestionReportSchemas: Record<string, SchemaObject> = {
  SuggestionReportGroup: strict(groupProperties),
  SuggestionReportMetrics: strict(metrics),
  SuggestionReport: strict({
    schemaVersion: { type: "string", enum: ["1.0"] }, generatedAt: dateTimeSchema("Instante UTC del snapshot; fechas visibles en Lima."),
    timezone: { type: "string", enum: ["America/Lima"] }, scope: { type: "string", enum: ["received_cohort_current_state"] },
    period: strict({ month: { type: "string", nullable: true, pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }, dateFrom: nullableDate, dateTo: nullableDate }),
    appliedFilters: {
      ...strict({
        recordType: enumSchema(Object.values(SuggestionRecordType)), area: enumSchema(Object.values(SuggestionArea)),
        status: enumSchema(["NEW", "IN_ANALYSIS", "ACTION_PLANNED", "FOLLOW_UP", "CLOSED"]),
        priority: enumSchema([...Object.values(SuggestionPriority), "UNASSIGNED"]), channel: enumSchema([...SUGGESTION_CHANNELS]),
        respondentType: enumSchema([...SUGGESTION_RESPONDENT_TYPES]), perceivedImportance: enumSchema(Object.values(SuggestionImportance)),
        isAnonymous: booleanSchema(), textSearchApplied: booleanSchema("q se aplica pero nunca se reproduce."),
      }, ["textSearchApplied"]),
      description: "Solo filtros enviados, sin defaults de atributos. Omitidos no restringen y no se incluyen. Fechas normalizadas en period. Nunca q ni datos personales.",
    },
    metrics: ref("SuggestionReportMetrics"),
    dataQuality: strict({
      responseTimeSampleCount: count("Muestra válida de atención."), responseTimeMissingCount: count("Atendidos sin fecha."),
      responseTimeInvalidCount: count("Atendidos con duración negativa/inválida, excluida de la media."),
      closureTimeSampleCount: count(), closureTimeMissingCount: count(), closureTimeInvalidCount: count(), recurrenceUnassessedCount: count(),
    }),
    distributions: strict({
      ...Object.fromEntries(["byRecordType", "byArea", "byPriority", "byStatus", "byChannel", "actionResults"]
        .map((key) => [key, arrayOf(ref("SuggestionReportGroup"))])),
      highOrCriticalByStatus: arrayOf(strict({ ...groupProperties, observationCount: count() })),
      recurrentObservationsByArea: arrayOf(strict({ ...groupProperties, unassessedCount: count() })),
      openByArea: arrayOf(strict({ ...groupProperties, unassignedResponsibleCount: count() })),
      actionsByArea: arrayOf(strict({ value: stringSchema(), label: stringSchema(), ...actionCounts })),
    }),
    monthlyTrend: arrayOf(strict({ month: stringSchema("Mes de recepción en Lima. Completa meses sin casos dentro del periodo efectivo, máximo 120."),
      receivedCount: count(), attendedCount: count(), closedCount: count(), recurrentObservationCount: count() })),
    methodology: strict({
      notes: arrayOf(stringSchema()), denominators: { type: "object", additionalProperties: stringSchema() },
      limits: strict({ cases: count(), actions: count(), months: count() }),
    }),
  }),
};

export function suggestionReportEndpoint(filters: ParameterObject[]) {
  return secureEndpoint("get", "/api/v1/suggestions/report", "Suggestions", "Generar reporte filtrado y exportar PDF/Excel", {
    description: "Solo HR como rol efectivo; ADMIN recibe el archivo por los medios de HR y no accede a esta ruta. Un solo endpoint para JSON, PDF y Excel; mismo conjunto de filtros AND que la bandeja, sin page/take (400 si se envían). format=json por defecto. month=YYYY-MM (años 0001..9998) usa el mes de recepción en America/Lima y es incompatible con dateFrom/dateTo. Ejemplo octubre: 2026-10-01T05:00:00.000Z a 2026-11-01T04:59:59.999Z. Sin fechas incluye todo lo coincidente. Fechas inclusivas, con zona. No recibe filtros desconocidos, arrays u objetos. Lectura RepeatableRead: todos los indicadores/distribuciones/acciones respetan filtros. Cohorte de recepción con estado vigente al generar: NO es una foto histórica al cierre del mes ni actividad de cierres del mes. Incluye acciones de esos casos aunque se implementen después. Exporta solo agregados; omite nombres, códigos, contactos y todos los textos libres, incluido q. Cero casos: conteos 0, porcentajes/promedios null y archivos válidos. Límites en cualquier formato: " + SUGGESTION_REPORT_LIMITS.cases + " casos, " + SUGGESTION_REPORT_LIMITS.actions + " acciones y " + SUGGESTION_REPORT_LIMITS.months + " meses (también para rangos vacíos); 422 si se superan. Descargar no cambia estados ni versiones. Snapshot distinto en cada solicitud. Cache-Control: no-store. Content-Disposition seguro solo en descargas. PDF y XLSX usan el mismo DTO que JSON.",
    params: [
      queryParam("format", { type: "string", enum: ["json", "pdf", "xlsx"], default: "json" }),
      queryParam("month", { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$", example: "2026-10" }, false, "Años 0001..9998, mes en Lima; no combinar con dateFrom/dateTo."),
      ...filters,
    ],
    responses: {
      "200": {
        description: "Reporte agregado o archivo según format. Sin registros sigue devolviendo 200.",
        headers: { "Content-Disposition": { schema: stringSchema(), description: "attachment; filename seguro para PDF/XLSX." } },
        content: {
          "application/json": { schema: ref("SuggestionReport") },
          ...(binaryResponse("PDF", "application/pdf").content as Record<string, unknown>),
          ...(binaryResponse("Excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").content as Record<string, unknown>),
        },
      },
      ...Object.fromEntries([
        ["400", "Filtros, fechas, formato o combinación inválidos; page/take se rechazan."],
        ["401", "JWT ausente/inválido o usuario inactivo/no verificado."], ["403", "Rol efectivo distinto de HR o multirrol sin selección."],
        ["422", "Reporte supera límites; acote filtros/periodo. Nunca se devuelve truncado."],
        ["500", "Error interno seguro; si falla renderizado devuelve JSON sin headers de descarga."],
      ].map(([code, message]) => [code, jsonResponse(message, ref("SuggestionError"))])),
    },
  });
}
