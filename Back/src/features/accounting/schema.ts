import { z } from "zod";

const uuidSchema = z.string().uuid("ID must be a valid UUID");
const moneySchema = z
  .number()
  .finite()
  .positive("Amount must be greater than zero")
  .refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
    "Amount can have at most two decimal places"
  );

const paymentMethodSchema = z.enum([
  "YAPE",
  "PLIN",
  "CASH",
  "BANK_TRANSFER",
  "CARD",
]);

const incomeStatusSchema = z.enum([
  "ISSUED",
  "CANCELLATION_REQUESTED",
  "CORRECTION_REQUESTED",
  "PARTIALLY_REFUNDED",
  "CANCELED",
  "CORRECTED",
  "REFUNDED",
]);

const allocationSchema = z.object({
  appointmentId: uuidSchema,
  amount: moneySchema,
});

const incomePaymentBaseSchema = z
  .object({
    patientId: uuidSchema,
    totalAmount: moneySchema,
    paymentMethod: paymentMethodSchema,
    paidAt: z.string().datetime({ offset: true }).optional(),
    clientName: z.string().trim().min(1).max(160),
    clientDocument: z.string().trim().min(8).max(20),
    clientPhone: z.string().trim().min(6).max(20),
    allocations: z.array(allocationSchema).min(1).max(100),
  })
  .strict();

const validatePaymentAllocations = (
  {
    allocations,
    totalAmount,
  }: { allocations: z.infer<typeof allocationSchema>[]; totalAmount: number },
  ctx: z.RefinementCtx
) => {
    const appointmentIds = allocations.map((item) => item.appointmentId);
    if (new Set(appointmentIds).size !== appointmentIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allocations"],
        message: "An appointment can only appear once in the same payment",
      });
    }

    const allocatedTotal = allocations.reduce(
      (sum, item) => sum + item.amount,
      0
    );
    if (Math.abs(allocatedTotal - totalAmount) >= 0.005) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalAmount"],
        message: "totalAmount must equal the sum of allocations",
      });
    }
  };

const incomePaymentBodySchema = incomePaymentBaseSchema.superRefine(
  validatePaymentAllocations
);

export const createAccountingServiceSchema = z.object({
  body: z
    .object({
      code: z.string().trim().min(1).max(40),
      name: z.string().trim().min(1).max(160),
      description: z.string().trim().max(500).optional(),
      defaultPrice: moneySchema.optional(),
    })
    .strict(),
});

export const listAccountingServicesSchema = z.object({
  query: z.object({
    includeInactive: z.enum(["true", "false"]).optional(),
  }),
});

export const configureAppointmentBillingSchema = z.object({
  params: z.object({ id: uuidSchema }),
  body: z
    .object({
      serviceId: uuidSchema,
      agreedAmount: moneySchema,
    })
    .strict(),
});

export const createIncomeSchema = z.object({
  body: incomePaymentBodySchema,
});

const optionalDateTimeQuery = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().datetime({ offset: true }).optional()
);

export const accountingBalanceSchema = z.object({
  query: z
    .object({
      from: optionalDateTimeQuery,
      to: optionalDateTimeQuery,
    })
    .superRefine(({ from, to }, ctx) => {
      if (from && to && new Date(from) >= new Date(to)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["to"],
          message: "'to' must be greater than 'from'",
        });
      }
    }),
});

export const listIncomesSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional().default(1),
      take: z.coerce.number().int().min(1).max(100).optional().default(20),
      from: optionalDateTimeQuery,
      to: optionalDateTimeQuery,
      patientId: uuidSchema.optional(),
      psychologistId: uuidSchema.optional(),
      paymentMethod: paymentMethodSchema.optional(),
      status: incomeStatusSchema.optional(),
      series: z.string().trim().min(1).max(10).optional(),
      receiptNumber: z.coerce.number().int().positive().optional(),
      search: z.string().trim().max(160).optional(),
    })
    .superRefine(({ from, to }, ctx) => {
      if (from && to && new Date(from) >= new Date(to)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["to"],
          message: "'to' must be greater than 'from'",
        });
      }
    }),
});

const localDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00-05:00`);
    if (Number.isNaN(parsed.getTime())) {
      return false;
    }

    return (
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Lima",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(parsed) === value
    );
  }, "Date must be valid");

export const dailyIncomeRegisterSchema = z.object({
  query: z.object({
    date: localDateSchema.optional(),
  }),
});

export const accountingIdSchema = z.object({
  params: z.object({ id: uuidSchema }),
});

export const listIncomeChangeRequestsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    take: z.coerce.number().int().min(1).max(100).optional().default(20),
    status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
    type: z.enum(["CANCELLATION", "CORRECTION", "REFUND"]).optional(),
  }),
});

export const createIncomeChangeRequestSchema = z.object({
  params: z.object({ id: uuidSchema }),
  body: z
    .object({
      type: z.enum(["CANCELLATION", "CORRECTION", "REFUND"]),
      reason: z.string().trim().min(5).max(1000),
      allocationId: uuidSchema.optional(),
      requestedAmount: moneySchema.optional(),
    })
    .strict()
    .superRefine(({ type, allocationId, requestedAmount }, ctx) => {
      if (type === "REFUND") {
        if (!allocationId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["allocationId"],
            message: "REFUND requires allocationId",
          });
        }
        if (!requestedAmount) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["requestedAmount"],
            message: "REFUND requires requestedAmount",
          });
        }
      }

      if (type !== "REFUND" && allocationId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["allocationId"],
          message: "allocationId is only valid for REFUND",
        });
      }

      if (type === "CANCELLATION" && requestedAmount) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["requestedAmount"],
          message: "requestedAmount is only valid for CORRECTION or REFUND",
        });
      }
    }),
});

const correctionReplacementSchema = incomePaymentBaseSchema
  .omit({ patientId: true })
  .extend({
    clientName: z.string().trim().min(1).max(160).optional(),
    clientDocument: z.string().trim().min(8).max(20).optional(),
    clientPhone: z.string().trim().min(6).max(20).optional(),
  })
  .superRefine(validatePaymentAllocations);

export const reviewIncomeChangeRequestSchema = z.object({
  params: z.object({ id: uuidSchema }),
  body: z
    .object({
      status: z.enum(["APPROVED", "REJECTED"]),
      reviewComment: z.string().trim().max(1000).optional(),
      replacement: correctionReplacementSchema.optional(),
    })
    .strict()
    .superRefine(({ status, replacement }, ctx) => {
      if (status === "REJECTED" && replacement) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["replacement"],
          message: "A rejected request cannot create a replacement receipt",
        });
      }
    }),
});

export type CreateAccountingServiceInput = z.infer<
  typeof createAccountingServiceSchema
>["body"];
export type ConfigureAppointmentBillingInput = z.infer<
  typeof configureAppointmentBillingSchema
>;
export type CreateIncomeInput = z.infer<typeof createIncomeSchema>["body"];
export type AccountingBalanceInput = z.infer<
  typeof accountingBalanceSchema
>["query"];
export type ListIncomesInput = z.infer<typeof listIncomesSchema>["query"];
export type DailyIncomeRegisterInput = z.infer<
  typeof dailyIncomeRegisterSchema
>["query"];
export type CreateIncomeChangeRequestInput = z.infer<
  typeof createIncomeChangeRequestSchema
>;
export type ListIncomeChangeRequestsInput = z.infer<
  typeof listIncomeChangeRequestsSchema
>["query"];
export type ReviewIncomeChangeRequestInput = z.infer<
  typeof reviewIncomeChangeRequestSchema
>;

export const generateMonthlyCloseSchema = z.object({
  body: z.object({
    year: z.coerce.number().int().min(2000).max(2100),
    month: z.coerce.number().int().min(1).max(12),
  })
});

export type GenerateMonthlyCloseInput = z.infer<typeof generateMonthlyCloseSchema>["body"];

export const listMonthlyClosesSchema = z.object({
  query: z.object({
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    status: z.enum(["OPEN", "PENDING_REVIEW", "OBSERVED", "APPROVED", "CLOSED"]).optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    take: z.coerce.number().int().min(1).max(100).optional().default(20),
  }),
});

export type ListMonthlyClosesInput = z.infer<typeof listMonthlyClosesSchema>["query"];

