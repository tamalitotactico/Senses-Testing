import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import type { 
  GetAuditDataPaginatedInput, 
  GetAccountingAuditLogsInput,
  GetAccountingAuditLogsByUserInput
} from "./schema";

export const getCashFlowService = async (params: GetAuditDataPaginatedInput) => {
  const page = params.page ? Number(params.page) : 1;
  const take = params.take ? Number(params.take) : 10;
  const skip = (page - 1) * take;

  const dateFilter: any = {};
  if (params.startDate) dateFilter.gte = params.startDate;
  if (params.endDate) dateFilter.lte = params.endDate;

  const incomeWhere = Object.keys(dateFilter).length > 0 ? { paidAt: dateFilter } : {};
  const expenseWhere = Object.keys(dateFilter).length > 0 ? { expenseDate: dateFilter } : {};

  const [incomes, expenses] = await Promise.all([
    prisma.accountingIncome.findMany({
      where: incomeWhere,
      include: {
        createdBy: { select: { id: true, firstName: true, lastName: true } },
        patient: { select: { id: true, firstName: true, lastName: true } }
      }
    }),
    prisma.accountingExpense.findMany({
      where: expenseWhere,
      include: {
        registeredBy: { select: { id: true, firstName: true, lastName: true } },
        responsible: { select: { id: true, firstName: true, lastName: true } }
      }
    }),
  ]);

  // Transform and combine
  const combinedFlow = [
    ...incomes.map(inc => ({
      id: inc.id,
      flowType: "INCOME" as const,
      date: inc.paidAt,
      amount: inc.totalAmount,
      concept: "Ingreso - " + inc.paymentMethod,
      status: inc.status,
      series: inc.series,
      number: inc.receiptNumber,
      person: inc.patient ? `${inc.patient.firstName} ${inc.patient.lastName}` : "N/A",
      user: `${inc.createdBy.firstName} ${inc.createdBy.lastName}`,
    })),
    ...expenses.map(exp => ({
      id: exp.id,
      flowType: "EXPENSE" as const,
      date: exp.expenseDate,
      amount: exp.amount, // O exp.totalExpense dependiendo de cómo esté configurado
      concept: exp.concept,
      status: exp.status,
      series: exp.series,
      number: exp.expenseNumber,
      person: exp.supplierName || "N/A",
      user: `${exp.registeredBy.firstName} ${exp.registeredBy.lastName}`,
    }))
  ];

  // Sort by date descending
  combinedFlow.sort((a, b) => b.date.getTime() - a.date.getTime());

  const total = combinedFlow.length;
  const paginatedData = combinedFlow.slice(skip, skip + take);

  return {
    data: paginatedData,
    meta: {
      total,
      page,
      take,
      totalPages: Math.ceil(total / take),
    },
  };
};

export const getAccountingAuditLogsService = async (params: GetAccountingAuditLogsInput) => {
  const page = params.page ? Number(params.page) : 1;
  const take = params.take ? Number(params.take) : 10;
  const skip = (page - 1) * take;

  const where: any = {};
  if (params.action) where.action = params.action;
  
  if (params.from || params.to) {
    where.createdAt = {};
    if (params.from) where.createdAt.gte = params.from;
    if (params.to) where.createdAt.lte = params.to;
  }

  const [logs, total] = await Promise.all([
    prisma.accountingAuditLog.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
      include: {
        performedBy: { select: { id: true, firstName: true, lastName: true, email: true } }
      }
    }),
    prisma.accountingAuditLog.count({ where }),
  ]);

  return {
    data: logs,
    meta: {
      total,
      page,
      take,
      totalPages: Math.ceil(total / take),
    },
  };
};

export const getAccountingAuditLogByIdService = async (id: string) => {
  const log = await prisma.accountingAuditLog.findUnique({
    where: { id },
    include: {
      performedBy: { select: { id: true, firstName: true, lastName: true, email: true } }
    }
  });

  if (!log) {
    throw new AppError("Registro de auditoría no encontrado", 404);
  }

  return log;
};

export const getAccountingAuditLogsByEntityService = async (entityType: string, entityId: string) => {
  return await prisma.accountingAuditLog.findMany({
    where: { entityType, entityId },
    orderBy: { createdAt: "desc" },
    include: {
      performedBy: { select: { id: true, firstName: true, lastName: true, email: true } }
    }
  });
};

export const getAccountingAuditLogsByUserService = async (userId: string, params: GetAccountingAuditLogsByUserInput) => {
  const page = params.page ? Number(params.page) : 1;
  const take = params.take ? Number(params.take) : 10;
  const skip = (page - 1) * take;

  const where = { performedById: userId };

  const [logs, total] = await Promise.all([
    prisma.accountingAuditLog.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
      include: {
        performedBy: { select: { id: true, firstName: true, lastName: true, email: true } }
      }
    }),
    prisma.accountingAuditLog.count({ where }),
  ]);

  return {
    data: logs,
    meta: {
      total,
      page,
      take,
      totalPages: Math.ceil(total / take),
    },
  };
};
