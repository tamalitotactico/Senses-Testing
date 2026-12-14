import { z } from "zod";

// For Cash Flow
export const getAuditDataPaginatedSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).optional(),
    take: z.coerce.number().min(1).optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
  }),
});

export type GetAuditDataPaginatedInput = z.infer<typeof getAuditDataPaginatedSchema>["query"];

// Endpoint 1: GET /accounting-audit
export const getAccountingAuditLogsSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).optional(),
    take: z.coerce.number().min(1).optional(),
    action: z.string().optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  }),
});

export type GetAccountingAuditLogsInput = z.infer<typeof getAccountingAuditLogsSchema>["query"];

// Endpoint 2: GET /accounting-audit/:id
export const getAccountingAuditLogByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de log inválido"),
  }),
});

// Endpoint 3: GET /accounting-audit/entity/:entityType/:entityId
export const getAccountingAuditLogsByEntitySchema = z.object({
  params: z.object({
    entityType: z.string().min(1),
    entityId: z.string().uuid("ID de entidad inválido"),
  }),
});

// Endpoint 4: GET /accounting-audit/user/:userId
export const getAccountingAuditLogsByUserSchema = z.object({
  params: z.object({
    userId: z.string().uuid("ID de usuario inválido"),
  }),
  query: z.object({
    page: z.coerce.number().min(1).optional(),
    take: z.coerce.number().min(1).optional(),
  }),
});

export type GetAccountingAuditLogsByUserInput = z.infer<typeof getAccountingAuditLogsByUserSchema>["query"];
