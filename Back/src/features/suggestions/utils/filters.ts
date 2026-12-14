import type { Prisma } from "@prisma/client";
import type { SuggestionFilters } from "../schema";

// Both the inbox and every report format use exactly the same predicate.
export function buildSuggestionWhere(filters: SuggestionFilters): Prisma.SuggestionWhereInput {
  const { q, priority, dateFrom, dateTo, ...attributes } = filters;
  const search = q?.replace(/[\\%_]/g, "\\$&");
  return {
    ...attributes,
    priority: priority === "UNASSIGNED" ? null : priority,
    OR: search ? [
      { code: { contains: search, mode: "insensitive" } },
      { message: { contains: search, mode: "insensitive" } },
    ] : undefined,
    createdAt: dateFrom || dateTo ? { gte: dateFrom, lte: dateTo } : undefined,
  };
}
