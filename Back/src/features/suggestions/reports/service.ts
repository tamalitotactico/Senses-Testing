import { Prisma, SuggestionStatus } from "@prisma/client";
import prisma from "../../../lib/prisma";
import { AppError } from "../../../common/utils";
import { suggestionCatalogs, SUGGESTION_REPORT_LIMITS as REPORT_LIMITS } from "../constants/catalogs";
import type { SuggestionFilters, SuggestionReportQuery } from "../schema";
import { buildSuggestionWhere } from "../utils/filters";
import type { ActionCounts, MonthlyReportPoint, ReportGroup, SuggestionReport, SuggestionReportMetrics } from "./types";

const DAY_MS = 86_400_000;
const timezone = "America/Lima";
const monthFormatter = new Intl.DateTimeFormat("en", { timeZone: timezone, year: "numeric", month: "2-digit", era: "short" });
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const percentage = (count: number, total: number) => total ? round(count * 100 / total) : null;
const tooLarge = () => new AppError("El reporte supera el límite de 50000 casos, 200000 acciones o 120 meses. Acote los filtros o el periodo", 422);

function monthIndex(date: Date) {
  const parts = monthFormatter.formatToParts(date);
  const displayedYear = Number(parts.find((part) => part.type === "year")!.value);
  const year = parts.find((part) => part.type === "era")?.value === "BC" ? 1 - displayedYear : displayedYear;
  return year * 12
    + Number(parts.find((part) => part.type === "month")!.value) - 1;
}

function monthKey(index: number) {
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String(index % 12 + 1).padStart(2, "0")}`;
}

// Find the first instant of the local month, including historic offsets/DST at midnight.
function monthStart(year: number, month: number) {
  const target = Date.parse(`${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01T00:00:00.000Z`);
  const wanted = year * 12 + month - 1;
  let low = target - 2 * DAY_MS;
  let high = target + 2 * DAY_MS;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (monthIndex(new Date(middle)) < wanted) low = middle + 1;
    else high = middle;
  }
  return new Date(low);
}

export function reportFilters(query: SuggestionReportQuery): SuggestionFilters {
  const { format: _format, month, ...filters } = query;
  if (!month) return filters;
  const [year, number] = month.split("-").map(Number);
  const next = number === 12 ? monthStart(year + 1, 1) : monthStart(year, number + 1);
  return { ...filters, dateFrom: monthStart(year, number), dateTo: new Date(next.getTime() - 1) };
}

const emptyActions = (): ActionCounts => ({
  registeredActionCount: 0, implementedActionCount: 0, evaluatedActionCount: 0, significantImprovementActionCount: 0,
});
const emptyMonth = (month: string): MonthlyReportPoint => ({
  month, receivedCount: 0, attendedCount: 0, closedCount: 0, recurrentObservationCount: 0,
});

function groups(options: { value: string; label: string }[]) {
  return new Map(options.map((option) => [option.value, { ...option, count: 0, percentage: null } as ReportGroup]));
}
function increment(map: Map<string, ReportGroup>, value: string) {
  const group = map.get(value) ?? { value, label: `${value} (histórico)`, count: 0, percentage: null };
  group.count++;
  map.set(value, group);
}
function finishGroups(map: Map<string, ReportGroup>, total: number) {
  return [...map.values()].map((group) => ({ ...group, percentage: percentage(group.count, total) }));
}

const reportCaseSelect = {
  id: true, createdAt: true, closedAt: true, status: true, recordType: true,
  area: true, priority: true, channel: true, isRecurrent: true,
  responsible: true, // Internal only: trim to count missing responsibility, never emit this text.
  // Only the first qualifying event; never load audit details or identities.
  history: {
    where: { fromStatus: SuggestionStatus.NEW, toStatus: { not: SuggestionStatus.NEW }, event: { not: "RECEIVED" as const } },
    orderBy: [{ createdAt: "asc" as const }, { version: "asc" as const }], take: 1,
    select: { createdAt: true },
  },
  actions: { select: { implementedAt: true, resultScore: true } },
} satisfies Prisma.SuggestionSelect;

const methodology: SuggestionReport["methodology"] = {
  notes: [
    "Registros recibidos en el periodo, con su situación vigente al generar. No reconstruye el estado al cierre del mes ni mide cierres ejecutados durante ese mes.",
    "Las acciones pertenecen a los casos filtrados; pueden implementarse después del periodo de recepción.",
    "Atendido: existe una salida histórica de NEW; volver a NEW o reabrir no elimina esa atención. El legado con estado distinto de NEW puede carecer de fecha.",
    "Respuesta: tiempo hasta la primera gestión de atención registrada. Los tiempos son días transcurridos de 24 horas, no días hábiles.",
    "Solo se promedian fechas válidas. Sin denominador o sin muestra, el valor es No aplica (null). La cobertura se informa por separado.",
    "La recurrencia se evalúa explícitamente por HR en observaciones y situaciones que requieren mejora; sin evaluar no equivale a no recurrente.",
    "Acciones creadas no equivalen a implementadas. Resultado 3 significa mejoró significativamente; su porcentaje usa solo acciones implementadas y evaluadas.",
    "Reporte agregado exclusivo de HR. Omite identidad, contacto y textos libres; filtros estrechos pueden producir grupos de un caso.",
  ],
  denominators: {
    attendedPercentage: "receivedCount", closedPercentage: "receivedCount",
    significantImprovementActionPercentage: "evaluatedActionCount",
    generalDistributions: "receivedCount", highOrCriticalByStatus: "highOrCriticalCount",
    recurrentObservationsByArea: "recurrentObservationCount", openByArea: "openCount", actionResults: "evaluatedActionCount",
  },
  limits: REPORT_LIMITS,
};

export async function getSuggestionReport(query: SuggestionReportQuery): Promise<SuggestionReport> {
  const filters = reportFilters(query);
  const where = buildSuggestionWhere(filters);
  return prisma.$transaction(async (tx) => {
    const generatedAt = new Date().toISOString();
    const total = await tx.suggestion.count({ where });
    if (total > REPORT_LIMITS.cases) throw tooLarge();
    const actionTotal = await tx.suggestionAction.count({ where: { suggestion: where } });
    if (actionTotal > REPORT_LIMITS.actions) throw tooLarge();
    const bounds = await tx.suggestion.aggregate({ where, _min: { createdAt: true }, _max: { createdAt: true } });
    const first = filters.dateFrom ?? bounds._min.createdAt;
    const last = filters.dateTo ?? bounds._max.createdAt;
    const start = first ? monthIndex(first) : null;
    const end = last ? monthIndex(last) : null;
    if (start !== null && end !== null && end - start + 1 > REPORT_LIMITS.months) throw tooLarge();
    const monthly = new Map<number, MonthlyReportPoint>();
    if (start !== null && end !== null) {
      for (let index = start; index <= end; index++) monthly.set(index, emptyMonth(monthKey(index)));
    }
    const metrics: SuggestionReportMetrics = {
      receivedCount: total, attendedCount: 0, attendedPercentage: null, closedCount: 0, closedPercentage: null, openCount: 0,
      averageResponseDays: null, averageClosureDays: null, highOrCriticalCount: 0, highOrCriticalObservationCount: 0,
      recurrentObservationCount: 0, recurrenceUnassessedCount: 0, ...emptyActions(),
      significantImprovementActionPercentage: null, implementedUnevaluatedActionCount: 0,
      unrecordedImplementationActionCount: 0, unassignedResponsibleCount: 0,
    };
    const quality: SuggestionReport["dataQuality"] = {
      responseTimeSampleCount: 0, responseTimeMissingCount: 0, responseTimeInvalidCount: 0,
      closureTimeSampleCount: 0, closureTimeMissingCount: 0, closureTimeInvalidCount: 0, recurrenceUnassessedCount: 0,
    };
    const byRecordType = groups(suggestionCatalogs.recordTypes);
    const byArea = groups(suggestionCatalogs.areas);
    const byPriority = groups([...suggestionCatalogs.priorities, { value: "UNASSIGNED", label: "Sin prioridad" }]);
    const byStatus = groups(suggestionCatalogs.statuses);
    const byChannel = groups(suggestionCatalogs.channels);
    const highByStatus = groups(suggestionCatalogs.statuses);
    const highObservations = new Map<string, number>();
    const recurring = groups(suggestionCatalogs.areas);
    const unassessed = new Map<string, number>();
    const openByArea = groups(suggestionCatalogs.areas);
    const unassignedByArea = new Map<string, number>();
    const actionsByArea = new Map(suggestionCatalogs.areas.map((area) => [area.value, { ...area, ...emptyActions() }]));
    const actionResults = groups(suggestionCatalogs.resultScores.map((score) => ({ value: String(score.value), label: score.label })));
    let responseSum = 0;
    let closureSum = 0;
    let cursor: string | undefined;
    while (true) {
      const cases = await tx.suggestion.findMany({
        where, select: reportCaseSelect, orderBy: { id: "asc" }, take: 500,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (!cases.length) break;
      for (const item of cases) {
        const observed = item.recordType === "OBSERVATION" || item.recordType === "IMPROVEMENT_NEEDED";
        const attended = item.history.length > 0 || item.status !== "NEW";
        const closed = item.status === "CLOSED";
        const recurrent = observed && item.isRecurrent === true;
        const index = monthIndex(item.createdAt);
        const point = monthly.get(index)!;
        point.receivedCount++;
        if (attended) {
          metrics.attendedCount++;
          point.attendedCount++;
          const firstResponse = item.history[0]?.createdAt;
          const duration = firstResponse ? firstResponse.getTime() - item.createdAt.getTime() : null;
          if (duration === null) quality.responseTimeMissingCount++;
          else if (!Number.isFinite(duration) || duration < 0) quality.responseTimeInvalidCount++;
          else { responseSum += duration; quality.responseTimeSampleCount++; }
        }
        if (closed) {
          metrics.closedCount++;
          point.closedCount++;
          const duration = item.closedAt ? item.closedAt.getTime() - item.createdAt.getTime() : null;
          if (duration === null) quality.closureTimeMissingCount++;
          else if (!Number.isFinite(duration) || duration < 0) quality.closureTimeInvalidCount++;
          else { closureSum += duration; quality.closureTimeSampleCount++; }
        } else {
          increment(openByArea, item.area);
          if (!item.responsible?.trim()) {
            metrics.unassignedResponsibleCount++;
            unassignedByArea.set(item.area, (unassignedByArea.get(item.area) ?? 0) + 1);
          }
        }
        if (item.priority === "HIGH" || item.priority === "CRITICAL") {
          metrics.highOrCriticalCount++;
          increment(highByStatus, item.status);
          if (observed) {
            metrics.highOrCriticalObservationCount++;
            highObservations.set(item.status, (highObservations.get(item.status) ?? 0) + 1);
          }
        }
        if (recurrent) {
          metrics.recurrentObservationCount++; point.recurrentObservationCount++; increment(recurring, item.area);
        }
        if (observed && item.isRecurrent === null) {
          metrics.recurrenceUnassessedCount++;
          unassessed.set(item.area, (unassessed.get(item.area) ?? 0) + 1);
        }
        increment(byRecordType, item.recordType); increment(byArea, item.area);
        increment(byPriority, item.priority ?? "UNASSIGNED"); increment(byStatus, item.status); increment(byChannel, item.channel);
        const area = actionsByArea.get(item.area)!;
        for (const action of item.actions) {
          metrics.registeredActionCount++; area.registeredActionCount++;
          if (!action.implementedAt) continue;
          metrics.implementedActionCount++; area.implementedActionCount++;
          if (action.resultScore === null) continue;
          metrics.evaluatedActionCount++; area.evaluatedActionCount++;
          increment(actionResults, String(action.resultScore));
          if (action.resultScore === 3) { metrics.significantImprovementActionCount++; area.significantImprovementActionCount++; }
        }
      }
      cursor = cases[cases.length - 1].id;
    }
    metrics.openCount = total - metrics.closedCount;
    metrics.attendedPercentage = percentage(metrics.attendedCount, total);
    metrics.closedPercentage = percentage(metrics.closedCount, total);
    metrics.averageResponseDays = quality.responseTimeSampleCount ? round(responseSum / quality.responseTimeSampleCount / DAY_MS) : null;
    metrics.averageClosureDays = quality.closureTimeSampleCount ? round(closureSum / quality.closureTimeSampleCount / DAY_MS) : null;
    metrics.significantImprovementActionPercentage = percentage(metrics.significantImprovementActionCount, metrics.evaluatedActionCount);
    metrics.implementedUnevaluatedActionCount = metrics.implementedActionCount - metrics.evaluatedActionCount;
    metrics.unrecordedImplementationActionCount = metrics.registeredActionCount - metrics.implementedActionCount;
    quality.recurrenceUnassessedCount = metrics.recurrenceUnassessedCount;
    const { q, dateFrom, dateTo, ...safeFilters } = filters;
    return {
      schemaVersion: "1.0", generatedAt, timezone, scope: "received_cohort_current_state",
      period: { month: query.month ?? null, dateFrom: dateFrom?.toISOString() ?? null, dateTo: dateTo?.toISOString() ?? null },
      appliedFilters: { ...safeFilters, textSearchApplied: q !== undefined }, metrics, dataQuality: quality,
      distributions: {
        byRecordType: finishGroups(byRecordType, total), byArea: finishGroups(byArea, total),
        byPriority: finishGroups(byPriority, total), byStatus: finishGroups(byStatus, total), byChannel: finishGroups(byChannel, total),
        highOrCriticalByStatus: finishGroups(highByStatus, metrics.highOrCriticalCount)
          .map((group) => ({ ...group, observationCount: highObservations.get(group.value) ?? 0 })),
        recurrentObservationsByArea: finishGroups(recurring, metrics.recurrentObservationCount)
          .map((group) => ({ ...group, unassessedCount: unassessed.get(group.value) ?? 0 })),
        openByArea: finishGroups(openByArea, metrics.openCount).map((group) => ({
          ...group, unassignedResponsibleCount: unassignedByArea.get(group.value) ?? 0,
        })),
        actionsByArea: [...actionsByArea.values()], actionResults: finishGroups(actionResults, metrics.evaluatedActionCount),
      },
      monthlyTrend: [...monthly.values()], methodology,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
}
