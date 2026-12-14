import { z } from "zod";

const isValidDateString = (dateStr: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [year, month, day] = dateStr.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
};

export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener formato YYYY-MM-DD")
  .refine(isValidDateString, {
    message: "Debe ser una fecha de calendario válida y real (YYYY-MM-DD)",
  });

/**
 * Convierte un query param a booleano aceptando explícitamente true/false ("true", "false", 1, 0, etc.)
 */
export const booleanQueryParam = (defaultValue = false) =>
  z.preprocess((val) => {
    if (val === undefined || val === null || val === "") return defaultValue;
    if (typeof val === "boolean") return val;
    if (typeof val === "string") {
      const lower = val.trim().toLowerCase();
      if (lower === "true" || lower === "1") return true;
      if (lower === "false" || lower === "0") return false;
    }
    return val;
  }, z.boolean());

/**
 * Convierte un query param a booleano opcional. Si se omite, retorna undefined.
 */
export const optionalBooleanQueryParam = z.preprocess((val) => {
  if (val === undefined || val === null || val === "") return undefined;
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const lower = val.trim().toLowerCase();
    if (lower === "true" || lower === "1") return true;
    if (lower === "false" || lower === "0") return false;
  }
  return val;
}, z.boolean().optional());

/**
 * Convierte un query param a entero validado con límites y valor por defecto.
 */
export const integerQueryParam = (min = 1, max?: number, defaultValue?: number) => {
  let innerSchema = z
    .number()
    .int({ message: "Debe ser un número entero" })
    .min(min, { message: `El valor mínimo es ${min}` });

  if (max !== undefined) {
    innerSchema = innerSchema.max(max, { message: `El valor máximo es ${max}` });
  }

  const schema = z.preprocess((val) => {
    if (val === undefined || val === null || val === "") return defaultValue;
    if (typeof val === "number") return Math.floor(val);
    if (typeof val === "string") {
      const num = Number(val);
      return Number.isInteger(num) ? num : val;
    }
    return val;
  }, innerSchema);

  return defaultValue !== undefined ? schema.default(defaultValue) : schema.optional();
};

export const punchSchema = z.object({
  body: z.object({
    dni: z
      .string()
      .length(8, "El DNI debe tener exactamente 8 dígitos")
      .regex(/^\d{8}$/, "El DNI debe contener solo dígitos numéricos"),
    source: z
      .enum(["DNI_MANUAL", "BARCODE", "BIOMETRIC"])
      .optional()
      .default("DNI_MANUAL"),
    stationLabel: z.string().max(100).optional().default("Recepción"),
    deviceId: z.string().max(100).optional(),
  }),
});
export type PunchInput = z.infer<typeof punchSchema>["body"];

export const undoPunchSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de marcaje inválido"),
  }),
});
export type UndoPunchInput = z.infer<typeof undoPunchSchema>["params"];

export const getTodayAttendanceSchema = z.object({
  query: z.object({
    search: z.string().optional(),
    role: z.string().optional(),
  }),
});
export type GetTodayAttendanceInput = z.infer<typeof getTodayAttendanceSchema>["query"];

export const getAttendanceRecordsSchema = z.object({
  query: z.object({
    from: calendarDateSchema.optional(),
    to: calendarDateSchema.optional(),
    userId: z.string().uuid("userId debe ser un UUID válido").optional(),
    source: z
      .enum(["DNI_MANUAL", "BARCODE", "BIOMETRIC", "MANUAL_ENTRY"])
      .optional(),
    includeVoided: booleanQueryParam(false),
    page: integerQueryParam(1, undefined, 1),
    take: integerQueryParam(1, 100, 20),
  }),
});
export type GetAttendanceRecordsInput = z.infer<typeof getAttendanceRecordsSchema>["query"];

export const manualPunchSchema = z.object({
  body: z.object({
    userId: z.string().uuid("userId debe ser un UUID válido"),
    type: z.enum(["IN", "OUT"], { message: "El tipo debe ser IN o OUT" }),
    punchedAt: z.string().datetime("punchedAt debe ser una fecha/hora válida en formato ISO"),
    reason: z
      .string()
      .min(10, "El motivo debe tener al menos 10 caracteres"),
    stationLabel: z.string().max(100).optional().default("Manual HR"),
  }),
});
export type ManualPunchInput = z.infer<typeof manualPunchSchema>["body"];

export const voidPunchSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de marcaje inválido"),
  }),
  body: z.object({
    reason: z
      .string()
      .min(10, "El motivo de anulación debe tener al menos 10 caracteres"),
  }),
});
export type VoidPunchInput = {
  params: z.infer<typeof voidPunchSchema>["params"];
  body: z.infer<typeof voidPunchSchema>["body"];
};

export const getAttendanceDaysSchema = z.object({
  query: z.object({
    from: calendarDateSchema.optional(),
    to: calendarDateSchema.optional(),
    userId: z.string().uuid("userId debe ser un UUID válido").optional(),
    status: z
      .enum([
        "PUNTUAL",
        "TARDANZA",
        "SALIDA_ANTICIPADA",
        "INCOMPLETO",
        "AUSENTE",
        "PERMISO",
        "SIN_HORARIO",
        "NO_LABORABLE",
        "PENDIENTE",
      ])
      .optional(),
    isJustified: optionalBooleanQueryParam,
    page: integerQueryParam(1, undefined, 1),
    take: integerQueryParam(1, 100, 20),
  }),
});
export type GetAttendanceDaysInput = z.infer<typeof getAttendanceDaysSchema>["query"];

export const justifyDaySchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de día de asistencia inválido"),
  }),
  body: z.object({
    justification: z
      .string()
      .min(10, "El motivo de justificación debe tener al menos 10 caracteres"),
  }),
});
export type JustifyDayInput = {
  params: z.infer<typeof justifyDaySchema>["params"];
  body: z.infer<typeof justifyDaySchema>["body"];
};

export const getAttendanceReportSchema = z.object({
  query: z.object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/, "El mes debe tener formato YYYY-MM"),
    userId: z.string().uuid("userId debe ser un UUID válido").optional(),
  }),
});
export type GetAttendanceReportInput = z.infer<typeof getAttendanceReportSchema>["query"];

export const exportAttendanceReportSchema = z.object({
  query: z.object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/, "El mes debe tener formato YYYY-MM"),
    userId: z.string().uuid("userId debe ser un UUID válido").optional(),
    format: z.enum(["xlsx", "pdf"]).optional().default("xlsx"),
  }),
});
export type ExportAttendanceReportInput = z.infer<typeof exportAttendanceReportSchema>["query"];

export const getMyAttendanceSchema = z.object({
  query: z.object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/, "El mes debe tener formato YYYY-MM")
      .optional(),
  }),
});
export type GetMyAttendanceInput = z.infer<typeof getMyAttendanceSchema>["query"];

export const updateAttendancePolicySchema = z.object({
  body: z.object({
    lateToleranceMinutes: z.number().int().min(0).max(60).optional(),
    earlyLeaveToleranceMinutes: z.number().int().min(0).max(60).optional(),
    antiDoublePunchSeconds: z.number().int().min(5).max(300).optional(),
    undoWindowMinutes: z.number().int().min(1).max(30).optional(),
    dailyCloseTime: z
      .string()
      .regex(/^([0-1]\d|2[0-3]):[0-5]\d$/, "dailyCloseTime debe tener formato HH:mm (ej. 23:30)")
      .optional(),
  }),
});
export type UpdateAttendancePolicyInput = z.infer<typeof updateAttendancePolicySchema>["body"];

export const createNonWorkingDaySchema = z.object({
  body: z.object({
    date: calendarDateSchema,
    description: z.string().min(1, "La descripción del día no laborable es requerida"),
  }),
});
export type CreateNonWorkingDayInput = z.infer<typeof createNonWorkingDaySchema>["body"];

export const deleteNonWorkingDaySchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de día no laborable inválido"),
  }),
});
export type DeleteNonWorkingDayInput = z.infer<typeof deleteNonWorkingDaySchema>["params"];

export const recalculateDaySchema = z.object({
  body: z.object({
    date: calendarDateSchema,
    userId: z.string().uuid("userId debe ser un UUID válido").optional(),
  }),
});
export type RecalculateDayInput = z.infer<typeof recalculateDaySchema>["body"];
