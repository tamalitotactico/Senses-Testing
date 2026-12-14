import { z } from "zod";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import {
  SuggestionArea,
  SuggestionClosureReason,
  SuggestionImportance,
  SuggestionPriority,
  SuggestionRecordType,
} from "@prisma/client";
import { SUGGESTION_CHANNELS, SUGGESTION_LIMITS, SUGGESTION_RESPONDENT_TYPES } from "./constants/catalogs";

const nullableText = (max: number) =>
  z.string().trim().max(max).nullish().transform((value) => value || null);

const contactPhoneSchema = nullableText(SUGGESTION_LIMITS.contactPhoneInputMax)
  .transform((value, ctx) => {
    if (!value) return null;
    const phone = parsePhoneNumberFromString(value, { defaultCountry: "PE", extract: false });
    if (!phone || !phone.isValid() || phone.ext) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ingrese un celular peruano válido o un número internacional con prefijo +, sin extensión",
      });
      return z.NEVER;
    }
    return phone.number as string;
  });

const suggestionFormSchema = z.object({
  respondentType: z.enum(SUGGESTION_RESPONDENT_TYPES),
  respondentTypeOther: nullableText(SUGGESTION_LIMITS.otherMax),
  recordType: z.nativeEnum(SuggestionRecordType),
  area: z.nativeEnum(SuggestionArea),
  areaOther: nullableText(SUGGESTION_LIMITS.otherMax),
  message: z.string().trim()
    .min(SUGGESTION_LIMITS.messageMin, "La descripción es obligatoria")
    .max(SUGGESTION_LIMITS.messageMax, "La descripción admite hasta 2000 caracteres"),
  improvementProposal: nullableText(SUGGESTION_LIMITS.improvementProposalMax),
  contactConsent: z.boolean(),
  contactName: nullableText(SUGGESTION_LIMITS.contactNameMax),
  contactPhone: contactPhoneSchema,
}).strict();

function validateFormConditions(input: z.output<typeof suggestionFormSchema>, ctx: z.RefinementCtx) {
  for (const [selection, field] of [
    ["respondentType", "respondentTypeOther"],
    ["area", "areaOther"],
  ] as const) {
    if (input[selection] === "OTHER" && !input[field]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom, path: [field],
        message: "Especifique el valor al seleccionar Otro",
      });
    } else if (input[selection] !== "OTHER" && input[field]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom, path: [field],
        message: "Solo se permite un valor al seleccionar Otro",
      });
    }
  }
  if (!input.contactConsent) {
    for (const field of ["contactName", "contactPhone"] as const) {
      if (input[field]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom, path: [field],
          message: "No envíe datos de contacto cuando prefiere mantener el anonimato",
        });
      }
    }
  }
}

export const createSuggestionBodySchema = suggestionFormSchema.extend({
  perceivedImportance: z.nativeEnum(SuggestionImportance),
}).superRefine(validateFormConditions);

export const createPhysicalSuggestionBodySchema = suggestionFormSchema.extend({
  perceivedImportance: z.nativeEnum(SuggestionImportance).nullish().transform((value) => value ?? null),
}).superRefine(validateFormConditions);

const queryInteger = (defaultValue: number, max: number) =>
  z.string().regex(/^[1-9]\d*$/, "Debe ser un número entero positivo")
    .transform(Number).pipe(z.number().int().safe().max(max))
    .default(String(defaultValue));

// Require a timezone, avoiding locale-dependent date parsing and ambiguous days.
const queryDate = z.string().datetime({ offset: true }).transform((value) => new Date(value)).pipe(z.date());
const statusSchema = z.enum(["NEW", "IN_ANALYSIS", "ACTION_PLANNED", "FOLLOW_UP", "CLOSED"]);
const expectedVersionSchema = z.number().int().min(1).max(2147483647);

export const suggestionFiltersSchema = z.object({
  q: z.string().trim().min(1).max(SUGGESTION_LIMITS.searchMax).optional(),
  status: statusSchema.optional(),
  recordType: z.nativeEnum(SuggestionRecordType).optional(),
  area: z.nativeEnum(SuggestionArea).optional(),
  priority: z.union([z.nativeEnum(SuggestionPriority), z.literal("UNASSIGNED")]).optional(),
  channel: z.enum(SUGGESTION_CHANNELS).optional(),
  respondentType: z.enum(SUGGESTION_RESPONDENT_TYPES).optional(),
  perceivedImportance: z.nativeEnum(SuggestionImportance).optional(),
  isAnonymous: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
  dateFrom: queryDate.optional(),
  dateTo: queryDate.optional(),
}).strict();

function validateDateRange(query: { dateFrom?: Date; dateTo?: Date }, ctx: z.RefinementCtx) {
  if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dateTo"], message: "Debe ser posterior o igual a dateFrom" });
  }
}

export const listSuggestionsQuerySchema = suggestionFiltersSchema.extend({
  page: queryInteger(1, 2147483647),
  take: queryInteger(20, SUGGESTION_LIMITS.pageSizeMax),
}).superRefine((query, ctx) => {
  validateDateRange(query, ctx);
  if ((query.page - 1) * query.take > 2147483647) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["page"], message: "La página solicitada excede el rango permitido" });
  }
});

export const suggestionReportQuerySchema = suggestionFiltersSchema.extend({
  format: z.enum(["json", "pdf", "xlsx"]).default("json"),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM")
    .refine((value) => Number(value.slice(0, 4)) >= 1 && Number(value.slice(0, 4)) <= 9998,
      "El año debe estar entre 0001 y 9998").optional(),
}).superRefine((query, ctx) => {
  validateDateRange(query, ctx);
  if (query.month && (query.dateFrom || query.dateTo)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["month"], message: "No combine month con dateFrom/dateTo" });
  }
});

export const suggestionIdParamsSchema = z.object({
  id: z.string().uuid("ID de sugerencia inválido"),
}).strict();

export const suggestionActionParamsSchema = suggestionIdParamsSchema.extend({
  actionId: z.string().uuid("ID de acción inválido"),
});

export const updateSuggestionBodySchema = z.object({
  expectedVersion: expectedVersionSchema,
  priority: z.nativeEnum(SuggestionPriority).nullable().optional(),
  responsible: nullableText(SUGGESTION_LIMITS.responsibleMax).optional(),
  isRecurrent: z.boolean().nullable().optional(),
  status: statusSchema.optional(),
  resultScore: z.number().int().min(1).max(3).optional(),
  closureReason: z.nativeEnum(SuggestionClosureReason).optional(),
  closureJustification: nullableText(SUGGESTION_LIMITS.closureJustificationMax).optional(),
}).strict().superRefine((input, ctx) => {
  if (input.priority === undefined && input.responsible === undefined && input.status === undefined && input.isRecurrent === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Envíe al menos un cambio de prioridad, responsable, estado o recurrencia" });
  }
  const closureFields = ["resultScore", "closureReason", "closureJustification"] as const;
  if (input.status !== "CLOSED") {
    for (const field of closureFields) {
      if (input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom, path: [field],
          message: "Los datos de cierre solo se permiten al cambiar el estado a CLOSED",
        });
      }
    }
    return;
  }
  for (const field of ["resultScore", "closureReason"] as const) {
    if (input[field] === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: "Este campo es obligatorio para cerrar el registro" });
    }
  }
  if (input.closureReason === "ADMINISTRATIVE" && !input.closureJustification) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom, path: ["closureJustification"],
      message: "El cierre administrativo exige una justificación",
    });
  }
});

const actionDueDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use el formato YYYY-MM-DD")
  .transform((value, ctx) => {
    const date = new Date(value + "T00:00:00.000Z");
    if (value.startsWith("0000") || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Ingrese una fecha válida" });
      return z.NEVER;
    }
    return date;
  });

export const createSuggestionActionBodySchema = z.object({
  expectedVersion: expectedVersionSchema,
  action: z.string().trim().min(1, "La acción es obligatoria").max(SUGGESTION_LIMITS.actionMax),
  responsible: nullableText(SUGGESTION_LIMITS.responsibleMax),
  dueDate: actionDueDateSchema.nullish().transform((value) => value ?? null),
  expectedEvidence: nullableText(SUGGESTION_LIMITS.expectedEvidenceMax),
}).strict();

export const updateSuggestionActionBodySchema = z.object({
  expectedVersion: expectedVersionSchema,
  implemented: z.boolean().optional(),
  implementationEvidence: z.string().trim().min(1).max(SUGGESTION_LIMITS.implementationEvidenceMax).nullable().optional(),
  resultScore: z.number().int().min(1).max(3).nullable().optional(),
}).strict().superRefine((input, ctx) => {
  if (input.implemented === undefined && input.implementationEvidence === undefined && input.resultScore === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Envíe al menos un cambio de implementación, evidencia o resultado" });
  }
  if (input.implemented === false && (input.implementationEvidence != null || input.resultScore != null)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["implemented"], message: "Al retirar implementación no envíe evidencia ni resultado no nulos" });
  }
});

export type CreateSuggestionInput = z.output<typeof createSuggestionBodySchema>;
export type CreatePhysicalSuggestionInput = z.output<typeof createPhysicalSuggestionBodySchema>;
export type ListSuggestionsQuery = z.output<typeof listSuggestionsQuerySchema>;
export type SuggestionFilters = z.output<typeof suggestionFiltersSchema>;
export type SuggestionReportQuery = z.output<typeof suggestionReportQuerySchema>;
export type UpdateSuggestionInput = z.output<typeof updateSuggestionBodySchema>;
export type CreateSuggestionActionInput = z.output<typeof createSuggestionActionBodySchema>;
export type UpdateSuggestionActionInput = z.output<typeof updateSuggestionActionBodySchema>;
