import { z } from "zod";

export const setCommissionRateSchema = z.object({
  body: z.object({
    psychologistId: z.string().uuid("ID de psicólogo inválido"),
    percentage: z.number().min(0).max(100, "El porcentaje debe estar entre 0 y 100"),
    validFrom: z.coerce.date().optional(), // Si no se provee, se usará "ahora"
  }),
});

export type SetCommissionRateInput = z.infer<typeof setCommissionRateSchema>["body"];

export const getActiveRatesPaginatedSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).optional(),
    take: z.coerce.number().min(1).optional(),
  }),
});

export type GetActiveRatesPaginatedInput = z.infer<typeof getActiveRatesPaginatedSchema>["query"];

export const getCommissionsPaginatedSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).optional(),
    take: z.coerce.number().min(1).optional(),
    status: z.enum(["PENDING", "READY_FOR_PAYMENT", "PAID"]).optional(),
    monthlyCloseId: z.string().uuid().optional(),
  }),
});

export type GetCommissionsPaginatedInput = z.infer<typeof getCommissionsPaginatedSchema>["query"];

export const getPsychologistCommissionsSchema = z.object({
  params: z.object({
    psychologistId: z.string().uuid("ID de psicólogo inválido"),
  }),
  query: z.object({
    status: z.enum(["PENDING", "READY_FOR_PAYMENT", "PAID"]).optional(),
  }),
});

export const markCommissionAsPaidSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de comisión inválido"),
  }),
});

export const getCommissionsReportSchema = z.object({
  query: z.object({
    from: z.string().datetime(),
    to: z.string().datetime(),
    psychologistId: z.string().uuid().optional(),
    page: z.coerce.number().min(1).optional(),
    take: z.coerce.number().int().min(1).max(100).optional(),
  }).refine((data) => new Date(data.from) < new Date(data.to), {
    message: "La fecha 'from' debe ser menor que 'to'",
    path: ["from"],
  }),
});

export type GetCommissionsReportInput = z.infer<typeof getCommissionsReportSchema>["query"];

export const getCommissionsReportDetailsSchema = z.object({
  query: z.object({
    psychologistId: z.string().uuid("ID de psicólogo inválido"),
    from: z.string().datetime(),
    to: z.string().datetime(),
    page: z.coerce.number().int().min(1).optional(),
    take: z.coerce.number().int().min(1).max(100).optional(),
  }).refine((data) => new Date(data.from) < new Date(data.to), {
    message: "La fecha 'from' debe ser menor que 'to'",
    path: ["from"],
  }),
});

export type GetCommissionsReportDetailsInput = z.infer<typeof getCommissionsReportDetailsSchema>["query"];

