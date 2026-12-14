import { z } from "zod";

const WeekDayEnum = z.enum([
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
]);

export const isValidCalendarDate = (dateStr: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [yearStr, monthStr, dayStr] = dateStr.split("-");
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);

  if (isNaN(year) || isNaN(month) || isNaN(day)) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;

  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  return day <= daysInMonth[month - 1];
};

export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener formato YYYY-MM-DD")
  .refine(isValidCalendarDate, {
    message: "Debe ser una fecha de calendario válida y real (YYYY-MM-DD)",
  });

export const createWorkScheduleSchema = z.object({
  body: z
    .object({
      day: WeekDayEnum,
      startTime: z.string().datetime("startTime must be a valid DateTime"),
      endTime: z.string().datetime("endTime must be a valid DateTime"),
      userId: z.string().uuid("userId must be a valid UUID"),
      officeId: z.string().uuid("officeId must be a valid UUID"),
    })
    .strict(),
});

export type CreateWorkScheduleInput = z.infer<
  typeof createWorkScheduleSchema
>["body"];

export const getAllWorkSchedulesSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1, "Page must be at least 1").optional(),
    take: z.coerce.number().min(1, "Limit must be at least 1").optional(),
  }),
});

export type GetAllWorkSchedulesInput = z.infer<
  typeof getAllWorkSchedulesSchema
>["query"];

export const getWorkScheduleByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid("WorkSchedule ID must be a valid UUID"),
  }),
});

export type GetWorkScheduleByIdInput = z.infer<
  typeof getWorkScheduleByIdSchema
>["params"];

export const getWorkSchedulesByUserIdSchema = z.object({
  params: z.object({
    id: z.string().uuid("User ID must be a valid UUID"),
  }),
  query: z.object({
    page: z.coerce.number().min(1, "Page must be at least 1").optional(),
    take: z.coerce.number().min(1, "Limit must be at least 1").optional(),
  }),
});

export type GetWorkSchedulesByUserIdInput = z.infer<
  typeof getWorkSchedulesByUserIdSchema
>;

export const updateWorkScheduleSchema = z.object({
  params: z.object({
    id: z.string().uuid("WorkSchedule ID must be a valid UUID"),
  }),
  body: z
    .object({
      day: WeekDayEnum.optional(),
      startTime: z
        .string()
        .datetime("startTime must be a valid DateTime")
        .optional(),
      endTime: z
        .string()
        .datetime("endTime must be a valid DateTime")
        .optional(),
      userId: z.string().uuid("User ID must be a valid UUID").optional(),
      officeId: z.string().uuid("Office ID must be a valid UUID").optional(),
    })
    .strict(),
});

export type UpdateWorkScheduleInput = z.infer<typeof updateWorkScheduleSchema>;

export const getConsolidatedDailyMatrixSchema = z.object({
  query: z.object({
    locationId: z.string().uuid("locationId must be a valid UUID"),
    date: calendarDateSchema,
    psychologistId: z
      .string()
      .uuid("psychologistId must be a valid UUID")
      .optional(),
    shift: z.enum(["MORNING", "AFTERNOON", "ALL"]).optional(),
  }),
});

export type GetConsolidatedDailyMatrixInput = z.infer<
  typeof getConsolidatedDailyMatrixSchema
>["query"];

export const getConsolidatedWeeklyMatrixSchema = z.object({
  query: z.object({
    locationId: z.string().uuid("locationId must be a valid UUID"),
    weekStartDate: calendarDateSchema,
    psychologistId: z
      .string()
      .uuid("psychologistId must be a valid UUID")
      .optional(),
  }),
});

export type GetConsolidatedWeeklyMatrixInput = z.infer<
  typeof getConsolidatedWeeklyMatrixSchema
>["query"];

export const getConsolidatedMatrixFiltersSchema = z.object({
  query: z.object({
    locationId: z.string().uuid("locationId must be a valid UUID").optional(),
  }),
});

export type GetConsolidatedMatrixFiltersInput = z.infer<
  typeof getConsolidatedMatrixFiltersSchema
>["query"];

export const getOfficeDailyDetailSchema = z.object({
  params: z.object({
    officeId: z.string().uuid("officeId must be a valid UUID"),
  }),
  query: z.object({
    date: calendarDateSchema,
  }),
});

export type GetOfficeDailyDetailInput = {
  params: z.infer<typeof getOfficeDailyDetailSchema>["params"];
  query: z.infer<typeof getOfficeDailyDetailSchema>["query"];
};

export const exportConsolidatedDailyMatrixSchema = z.object({
  query: z.object({
    locationId: z.string().uuid("locationId must be a valid UUID"),
    date: calendarDateSchema,
    psychologistId: z
      .string()
      .uuid("psychologistId must be a valid UUID")
      .optional(),
    shift: z.enum(["MORNING", "AFTERNOON", "ALL"]).optional(),
    format: z.enum(["xlsx", "csv"]).optional().default("xlsx"),
  }),
});

export type ExportConsolidatedDailyMatrixInput = z.infer<
  typeof exportConsolidatedDailyMatrixSchema
>["query"];
