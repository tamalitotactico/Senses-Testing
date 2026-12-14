import { z } from "zod";

export const getAccountingExpensesPaginatedSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).optional(),
    take: z.coerce.number().min(1).optional(),
    status: z.string().optional(),
    type: z.string().optional(),
    search: z.string().optional(), // For concept or supplier name
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
  }),
});

export type GetAccountingExpensesPaginatedInput = z.infer<typeof getAccountingExpensesPaginatedSchema>["query"];

export const createAccountingExpenseSchema = z.object({
  body: z.object({
    type: z.enum(["FIXED", "VARIABLE", "ASSET"]),
    concept: z.string().min(1, "El concepto es obligatorio"),
    amount: z.number().positive("El monto debe ser positivo"),
    purpose: z.enum(["SERVICES", "MATERIALS", "TAXES", "OTHER"]),
    
    supplierName: z.string().optional(),
    supplierDocument: z.string().optional(),
    receiptType: z.enum(["INVOICE", "ELECTRONIC_RECEIPT", "TICKET", "SCREENSHOT", "NO_RECEIPT"]),
    receiptNumber: z.string().optional(),
    paymentMethod: z.enum(["YAPE", "PLIN", "CASH", "BANK_TRANSFER", "CARD"]),
    evidenceUrl: z.string().url("Debe ser una URL válida").optional().or(z.literal("")),
    observations: z.string().optional(),

    responsibleId: z.string().uuid("ID de responsable inválido").optional(),
    monthlyCloseId: z.string().uuid("ID de cierre mensual inválido").optional(),
  }),
});

export type CreateAccountingExpenseInput = z.infer<typeof createAccountingExpenseSchema>["body"];

export const updateAccountingExpenseSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de egreso inválido"),
  }),
  body: z.object({
    type: z.enum(["FIXED", "VARIABLE", "ASSET"]).optional(),
    concept: z.string().min(1).optional(),
    amount: z.number().positive().optional(),
    purpose: z.enum(["SERVICES", "MATERIALS", "TAXES", "OTHER"]).optional(),
    
    supplierName: z.string().optional(),
    supplierDocument: z.string().optional(),
    receiptType: z.enum(["INVOICE", "ELECTRONIC_RECEIPT", "TICKET", "SCREENSHOT", "NO_RECEIPT"]).optional(),
    receiptNumber: z.string().optional(),
    paymentMethod: z.enum(["YAPE", "PLIN", "CASH", "BANK_TRANSFER", "CARD"]).optional(),
    evidenceUrl: z.string().url().optional().or(z.literal("")),
    observations: z.string().optional(),

    responsibleId: z.string().uuid().optional(),
    monthlyCloseId: z.string().uuid().optional(),
  }),
});

export type UpdateAccountingExpenseInput = z.infer<typeof updateAccountingExpenseSchema>["body"];

export const updateAccountingExpenseStatusSchema = z.object({
  params: z.object({
    id: z.string().uuid("ID de egreso inválido"),
  }),
  body: z.object({
    status: z.enum(["PENDING", "APPROVED", "REJECTED"]),
    reviewComment: z.string().optional(),
  }),
});

export type UpdateAccountingExpenseStatusInput = z.infer<typeof updateAccountingExpenseStatusSchema>["body"];
