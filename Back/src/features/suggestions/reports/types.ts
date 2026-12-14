import type { SuggestionFilters } from "../schema";

export interface ReportGroup {
  value: string;
  label: string;
  count: number;
  percentage: number | null;
}

export interface ActionCounts {
  registeredActionCount: number;
  implementedActionCount: number;
  evaluatedActionCount: number;
  significantImprovementActionCount: number;
}

export interface SuggestionReportMetrics extends ActionCounts {
  receivedCount: number;
  attendedCount: number;
  attendedPercentage: number | null;
  closedCount: number;
  closedPercentage: number | null;
  openCount: number;
  averageResponseDays: number | null;
  averageClosureDays: number | null;
  highOrCriticalCount: number;
  highOrCriticalObservationCount: number;
  recurrentObservationCount: number;
  recurrenceUnassessedCount: number;
  significantImprovementActionPercentage: number | null;
  implementedUnevaluatedActionCount: number;
  unrecordedImplementationActionCount: number;
  unassignedResponsibleCount: number;
}

export interface ReportDataQuality {
  responseTimeSampleCount: number;
  responseTimeMissingCount: number;
  responseTimeInvalidCount: number;
  closureTimeSampleCount: number;
  closureTimeMissingCount: number;
  closureTimeInvalidCount: number;
  recurrenceUnassessedCount: number;
}

export interface MonthlyReportPoint {
  month: string;
  receivedCount: number;
  attendedCount: number;
  closedCount: number;
  recurrentObservationCount: number;
}

export interface SuggestionReport {
  schemaVersion: "1.0";
  generatedAt: string;
  timezone: "America/Lima";
  scope: "received_cohort_current_state";
  period: { month: string | null; dateFrom: string | null; dateTo: string | null };
  appliedFilters: Omit<SuggestionFilters, "q" | "dateFrom" | "dateTo"> & { textSearchApplied: boolean };
  metrics: SuggestionReportMetrics;
  dataQuality: ReportDataQuality;
  distributions: {
    byRecordType: ReportGroup[];
    byArea: ReportGroup[];
    byPriority: ReportGroup[];
    byStatus: ReportGroup[];
    byChannel: ReportGroup[];
    highOrCriticalByStatus: (ReportGroup & { observationCount: number })[];
    recurrentObservationsByArea: (ReportGroup & { unassessedCount: number })[];
    openByArea: (ReportGroup & { unassignedResponsibleCount: number })[];
    actionsByArea: ({ value: string; label: string } & ActionCounts)[];
    actionResults: ReportGroup[];
  };
  monthlyTrend: MonthlyReportPoint[];
  methodology: {
    notes: string[];
    denominators: Record<string, string>;
    limits: { cases: number; actions: number; months: number };
  };
}
