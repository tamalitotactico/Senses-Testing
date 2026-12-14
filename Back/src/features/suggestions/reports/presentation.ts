import { suggestionCatalogs } from "../constants/catalogs";
import type { ReportGroup, SuggestionReport, SuggestionReportMetrics } from "./types";

export type ReportCell = string | number | null | { value: number | null; format: "percentage" | "days" };
export interface ReportTable { title: string; sheet: string; headers: string[]; rows: ReportCell[][] }
const percent = (value: number | null): ReportCell => ({ value, format: "percentage" });

const metricLabels: Record<keyof SuggestionReportMetrics, string> = {
  receivedCount: "Registros recibidos", attendedCount: "Registros atendidos", attendedPercentage: "Porcentaje atendido",
  closedCount: "Registros cerrados", closedPercentage: "Porcentaje cerrado", openCount: "Registros pendientes",
  averageResponseDays: "Tiempo hasta primera atención registrada (días)", averageClosureDays: "Tiempo hasta cierre vigente (días)",
  highOrCriticalCount: "Registros de prioridad alta o crítica", highOrCriticalObservationCount: "Observaciones de prioridad alta o crítica",
  recurrentObservationCount: "Observaciones recurrentes confirmadas", recurrenceUnassessedCount: "Observaciones sin evaluar recurrencia",
  registeredActionCount: "Acciones registradas", implementedActionCount: "Acciones implementadas",
  evaluatedActionCount: "Acciones implementadas y evaluadas", significantImprovementActionCount: "Acciones con resultado 3",
  significantImprovementActionPercentage: "Resultado 3 entre acciones evaluadas",
  implementedUnevaluatedActionCount: "Implementadas sin medición", unrecordedImplementationActionCount: "Sin implementación registrada",
  unassignedResponsibleCount: "Pendientes sin responsable",
};

export function reportHeader(report: SuggestionReport): string[] {
  const date = (value: string | null) => value ? new Intl.DateTimeFormat("es-PE", {
    timeZone: report.timezone, dateStyle: "medium", timeStyle: "short",
  }).format(new Date(value)) : "Sin límite";
  const filters = report.appliedFilters;
  const catalogs: Record<string, { value: string; label: string }[]> = {
    status: suggestionCatalogs.statuses, recordType: suggestionCatalogs.recordTypes, area: suggestionCatalogs.areas,
    priority: [...suggestionCatalogs.priorities, { value: "UNASSIGNED", label: "Sin prioridad" }],
    channel: suggestionCatalogs.channels, respondentType: suggestionCatalogs.respondentTypes,
    perceivedImportance: suggestionCatalogs.perceivedImportances,
  };
  const labels: Record<string, string> = {
    status: "Estado", recordType: "Tipo", area: "Área", priority: "Prioridad", channel: "Canal",
    respondentType: "Procedencia", perceivedImportance: "Importancia percibida", isAnonymous: "Anónimo",
  };
  const applied = Object.entries(filters).filter(([key, value]) => key !== "textSearchApplied" && value !== undefined)
    .map(([key, value]) => `${labels[key]}: ${typeof value === "boolean" ? value ? "Sí" : "No"
      : catalogs[key]?.find((option) => option.value === value)?.label ?? String(value)}`);
  if (filters.textSearchApplied) applied.push("Búsqueda textual aplicada");
  return [
    `Recepción: ${report.period.month ?? `${date(report.period.dateFrom)} a ${date(report.period.dateTo)}`}`,
    `Generado: ${date(report.generatedAt)} (${report.timezone})`,
    `Filtros: ${applied.join("; ") || "Todos los registros"}`,
    ...(report.metrics.receivedCount === 0 ? ["Sin registros para los filtros seleccionados"] : []),
  ];
}

export function reportTables(report: SuggestionReport): ReportTable[] {
  const grouped = (title: string, rows: ReportGroup[]): ReportTable => ({
    title, sheet: "Distribuciones", headers: ["Categoría", "Cantidad", "Porcentaje"],
    rows: rows.map((group) => [group.label, group.count, percent(group.percentage)]),
  });
  const d = report.distributions;
  return [
    { title: "Indicadores", sheet: "Resumen", headers: ["Indicador", "Valor"],
      rows: (Object.keys(metricLabels) as (keyof SuggestionReportMetrics)[]).map((key) => [metricLabels[key],
        key.endsWith("Percentage") ? percent(report.metrics[key]) : key.endsWith("Days")
          ? { value: report.metrics[key], format: "days" } : report.metrics[key]]),
    },
    { title: "Cobertura y calidad de datos", sheet: "Resumen", headers: ["Indicador", "Cantidad"], rows: [
      ["Muestra válida de primera atención", report.dataQuality.responseTimeSampleCount],
      ["Atendidos sin fecha de primera atención", report.dataQuality.responseTimeMissingCount],
      ["Fechas de atención inválidas", report.dataQuality.responseTimeInvalidCount],
      ["Muestra válida de cierre", report.dataQuality.closureTimeSampleCount],
      ["Cerrados sin fecha de cierre", report.dataQuality.closureTimeMissingCount],
      ["Fechas de cierre inválidas", report.dataQuality.closureTimeInvalidCount],
      ["Observaciones sin evaluar recurrencia", report.dataQuality.recurrenceUnassessedCount],
    ] },
    grouped("Distribución por tipo", d.byRecordType), grouped("Distribución por área", d.byArea),
    grouped("Distribución por prioridad", d.byPriority), grouped("Distribución por estado", d.byStatus),
    grouped("Distribución por canal", d.byChannel),
    { title: "Prioridad alta/crítica por estado", sheet: "Prioridades", headers: ["Estado", "Registros", "Porcentaje", "Observaciones"],
      rows: d.highOrCriticalByStatus.map((group) => [group.label, group.count, percent(group.percentage), group.observationCount]) },
    { title: "Pendientes por área", sheet: "Pendientes", headers: ["Área", "Pendientes", "Porcentaje", "Sin responsable"],
      rows: d.openByArea.map((group) => [group.label, group.count, percent(group.percentage), group.unassignedResponsibleCount]) },
    { title: "Acciones por área", sheet: "Acciones", headers: ["Área", "Registradas", "Implementadas", "Evaluadas", "Resultado 3"],
      rows: d.actionsByArea.map((group) => [group.label, group.registeredActionCount, group.implementedActionCount,
        group.evaluatedActionCount, group.significantImprovementActionCount]) },
    { ...grouped("Resultados de acciones evaluadas", d.actionResults), sheet: "Acciones" },
    { title: "Recurrencia de observaciones por área", sheet: "Recurrencia", headers: ["Área", "Recurrentes", "Porcentaje", "Sin evaluar"],
      rows: d.recurrentObservationsByArea.map((group) => [group.label, group.count, percent(group.percentage), group.unassessedCount]) },
    { title: "Tendencia por mes de recepción", sheet: "Tendencia", headers: ["Mes", "Recibidos", "Atendidos", "Cerrados", "Recurrentes"],
      rows: report.monthlyTrend.map((point) => [point.month, point.receivedCount, point.attendedCount,
        point.closedCount, point.recurrentObservationCount]) },
  ];
}

export function cellText(cell: ReportCell) {
  if (cell === null) return "No aplica";
  if (typeof cell !== "object") return String(cell);
  if (cell.value === null) return "No aplica";
  return cell.value.toFixed(2) + (cell.format === "percentage" ? "%" : "");
}
