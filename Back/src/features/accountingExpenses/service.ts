import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import type { 
  GetAccountingExpensesPaginatedInput, 
  CreateAccountingExpenseInput, 
  UpdateAccountingExpenseInput,
  UpdateAccountingExpenseStatusInput
} from "./schema";
import { AccountingExpenseStatus } from "@prisma/client";

export const getAccountingExpensesService = async (
  params: GetAccountingExpensesPaginatedInput,
  registeredById?: string
) => {
  const page = params.page ? Number(params.page) : 1;
  const take = params.take ? Number(params.take) : 10;
  const skip = (page - 1) * take;

  const where: any = registeredById ? { registeredById } : {};
  if (params.status) where.status = params.status;
  if (params.type) where.type = params.type;
  if (params.search) {
    where.OR = [
      { concept: { contains: params.search, mode: "insensitive" } },
      { supplierName: { contains: params.search, mode: "insensitive" } },
      { supplierDocument: { contains: params.search, mode: "insensitive" } },
    ];
  }

  if (params.startDate || params.endDate) {
    where.expenseDate = {};
    if (params.startDate) where.expenseDate.gte = params.startDate;
    if (params.endDate) where.expenseDate.lte = params.endDate;
  }

  const [expenses, total] = await Promise.all([
    prisma.accountingExpense.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        expenseDate: true,
        type: true,
        concept: true,
        amount: true,
        purpose: true,
        supplierName: true,
        supplierDocument: true,
        receiptType: true,
        receiptNumber: true,
        paymentMethod: true,
        observations: true,
        status: true,
        createdAt: true,
      },
    }),
    prisma.accountingExpense.count({ where }),
  ]);

  return {
    data: expenses,
    meta: {
      total,
      page,
      take,
      totalPages: Math.ceil(total / take),
    },
  };
};

export const getAccountingExpenseByIdService = async (id: string) => {
  const expense = await prisma.accountingExpense.findUnique({
    where: { id },
    include: {
      registeredBy: { select: { id: true, firstName: true, lastName: true, email: true } },
      responsible: { select: { id: true, firstName: true, lastName: true, email: true } },
      reviewedBy: { select: { id: true, firstName: true, lastName: true, email: true } },
      monthlyClose: { select: { id: true, month: true, year: true, status: true } },
    },
  });

  if (!expense) {
    throw new AppError("Egreso contable no encontrado", 404);
  }

  return expense;
};

import { validateOperationInOpenPeriod } from "../accounting/monthlyClose";

export const createAccountingExpenseService = async (registeredById: string, data: CreateAccountingExpenseInput) => {
  const seriesString = "EGR-001";
  
  return await prisma.$transaction(async (tx) => {
    await validateOperationInOpenPeriod(tx as any, new Date());

    // 1. Obtener o crear la secuencia
    let sequence = await tx.accountingSequence.findUnique({
      where: {
        documentType_series: {
          documentType: "EXPENSE_RECORD",
          series: seriesString,
        }
      }
    });

    if (!sequence) {
      sequence = await tx.accountingSequence.create({
        data: {
          documentType: "EXPENSE_RECORD",
          series: seriesString,
          nextNumber: 1,
        }
      });
    }

    const currentNumber = sequence.nextNumber;

    // 2. Incrementar la secuencia para el próximo registro
    await tx.accountingSequence.update({
      where: { id: sequence.id },
      data: { nextNumber: currentNumber + 1 },
    });

    // 3. Crear el egreso
    const expense = await tx.accountingExpense.create({
      data: {
        ...data,
        series: seriesString,
        expenseNumber: currentNumber,
        registeredById,
      },
    });

    return expense;
  });
};

export const updateAccountingExpenseService = async (id: string, data: UpdateAccountingExpenseInput) => {
  const expense = await prisma.accountingExpense.findUnique({ where: { id } });
  if (!expense) throw new AppError("Egreso contable no encontrado", 404);

  // Solo se pueden modificar si están pendientes
  if (expense.status !== AccountingExpenseStatus.PENDING) {
    throw new AppError("No se puede editar un egreso que no esté en estado PENDIENTE", 400);
  }

  return await prisma.accountingExpense.update({
    where: { id },
    data,
  });
};

export const updateAccountingExpenseStatusService = async (
  id: string, 
  reviewerId: string, 
  data: UpdateAccountingExpenseStatusInput
) => {
  const expense = await prisma.accountingExpense.findUnique({ where: { id }, include: { monthlyClose: true } });
  if (!expense) throw new AppError("Egreso contable no encontrado", 404);

  if (expense.monthlyClose && expense.monthlyClose.status !== "OPEN") {
    throw new AppError("No se puede cambiar el estado de un egreso incluido en un cierre contable que ya ha sido generado", 409);
  }

  return await prisma.accountingExpense.update({
    where: { id },
    data: {
      status: data.status,
      reviewComment: data.reviewComment,
      reviewedById: reviewerId,
      reviewedAt: new Date(),
    },
  });
};

export const deleteAccountingExpenseService = async (id: string) => {
  const expense = await prisma.accountingExpense.findUnique({ where: { id } });
  if (!expense) throw new AppError("Egreso contable no encontrado", 404);

  if (expense.status !== AccountingExpenseStatus.PENDING) {
    throw new AppError("Solo se pueden eliminar egresos en estado PENDIENTE", 400);
  }

  // Eliminar el registro (o cambiar a CANCELLED si prefieres no borrar en cascada)
  // Aquí usamos borrado físico de acuerdo al estándar habitual, pero si prefieres lógico, sería un update.
  return await prisma.accountingExpense.delete({
    where: { id },
  });
};
