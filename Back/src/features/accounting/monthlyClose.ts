import { Prisma, AccountingIncomeStatus, AccountingExpenseStatus } from "@prisma/client";
import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";

export const validateOperationInOpenPeriod = async (
  tx: Prisma.TransactionClient,
  operationDate: Date
) => {
  const limaDateStr = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "numeric",
  }).format(operationDate);

  const [m, y] = limaDateStr.split("/");
  const month = parseInt(m, 10);
  const year = parseInt(y, 10);

  const existingClose = await tx.accountingMonthlyClose.findFirst({
    where: { year, month },
    select: { status: true },
  });

  if (
    existingClose &&
    (existingClose.status === "PENDING_REVIEW" ||
      existingClose.status === "APPROVED" ||
      existingClose.status === "CLOSED")
  ) {
    throw new AppError(
      "No se pueden registrar movimientos en un periodo contable que ya tiene un cierre generado",
      409
    );
  }
};

export const generateMonthlyCloseService = async (year: number, month: number, submittedById: string) => {
  return await prisma.$transaction(async (tx) => {
    // Check if close exists
    const existingClose = await tx.accountingMonthlyClose.findFirst({
      where: { year, month },
    });

    if (existingClose) {
      throw new AppError(`Ya existe un cierre para el periodo ${year}-${month}.`, 409);
    }

    // Lima time zones calculation
    const fromString = `${year}-${String(month).padStart(2, "0")}-01T00:00:00-05:00`;
    const from = new Date(fromString);

    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    const toString = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00-05:00`;
    const to = new Date(toString);

    // Block if there are pending receipt change requests in the period
    const pendingRequests = await tx.receiptChangeRequest.count({
      where: {
        status: "PENDING",
        income: {
          paidAt: { gte: from, lt: to },
        },
      },
    });

    if (pendingRequests > 0) {
      throw new AppError(
        "No se puede generar el cierre mientras existan anulaciones, correcciones o reembolsos pendientes en el periodo",
        422
      );
    }

    const validIncomeStatuses: AccountingIncomeStatus[] = [
      AccountingIncomeStatus.ISSUED,
      AccountingIncomeStatus.CANCELLATION_REQUESTED,
      AccountingIncomeStatus.CORRECTION_REQUESTED,
      AccountingIncomeStatus.PARTIALLY_REFUNDED
    ];

    const allocations = await tx.accountingIncomeAllocation.findMany({
      where: {
        income: {
          paidAt: { gte: from, lt: to },
          status: { in: validIncomeStatuses },
        },
        status: { not: "REFUNDED" },
      },
      include: {
        income: true,
        appointment: {
          include: { user: true }
        }
      }
    });

    const expenses = await tx.accountingExpense.findMany({
      where: {
        expenseDate: { gte: from, lt: to },
        status: AccountingExpenseStatus.APPROVED,
        monthlyCloseId: null
      }
    });

    const monthlyClose = await tx.accountingMonthlyClose.create({
      data: {
        year,
        month,
        status: "PENDING_REVIEW",
        openingBalance: 0,
        totalIncome: 0,
        totalExpense: 0,
        closingBalance: 0,
        submittedById,
        submittedAt: new Date(),
      }
    });

    // Vincular incomes and expenses
    const incomeIds = Array.from(new Set(allocations.map((a) => a.incomeId)));
    if (incomeIds.length > 0) {
      await tx.accountingIncome.updateMany({
        where: { id: { in: incomeIds } },
        data: { monthlyCloseId: monthlyClose.id },
      });
    }

    const expenseIds = expenses.map((e) => e.id);
    if (expenseIds.length > 0) {
      await tx.accountingExpense.updateMany({
        where: { id: { in: expenseIds } },
        data: { monthlyCloseId: monthlyClose.id },
      });
    }

    let totalExpense = expenses.reduce((acc, exp) => acc.plus(exp.amount), new Prisma.Decimal(0));

    const psychMap = new Map<string, typeof allocations>();
    for (const alloc of allocations) {
      if (!alloc.appointment || !alloc.appointment.user) continue;
      const psychId = alloc.appointment.user.id;
      if (!psychMap.has(psychId)) psychMap.set(psychId, []);
      psychMap.get(psychId)!.push(alloc);
    }

    const psychIds = Array.from(psychMap.keys());
    const allRates = await tx.psychologistCommissionRate.findMany({
      where: { psychologistId: { in: psychIds } },
      orderBy: { validFrom: "desc" },
    });
    const ratesByPsych = new Map<string, typeof allRates>();
    for (const rate of allRates) {
      if (!ratesByPsych.has(rate.psychologistId)) ratesByPsych.set(rate.psychologistId, []);
      ratesByPsych.get(rate.psychologistId)!.push(rate);
    }

    let totalIncome = new Prisma.Decimal(0);

    for (const [psychId, psychAllocations] of psychMap.entries()) {
      const rates = ratesByPsych.get(psychId) || [];
      
      let psychGrossIncome = new Prisma.Decimal(0);
      let psychCommissionAmount = new Prisma.Decimal(0);
      let psychSensesAmount = new Prisma.Decimal(0);

      for (const alloc of psychAllocations) {
        const amount = alloc.amount;
        const refundedAmount = alloc.refundedAmount || new Prisma.Decimal(0);
        const montoEfectivo = amount.minus(refundedAmount);

        if (montoEfectivo.lte(0)) continue;

        const paidAt = alloc.income.paidAt;
        const applicableRate = rates.find(r => 
          r.validFrom <= paidAt && 
          (!r.validTo || paidAt < r.validTo)
        );

        if (!applicableRate) {
          throw new AppError(`No se puede cerrar el periodo. El psiclogo ${psychId} no tiene tasa configurada para pagos en ${paidAt.toISOString()}`, 422);
        }

        const percentage = applicableRate.percentage;
        const allocCommission = montoEfectivo.times(percentage).dividedBy(100).toDecimalPlaces(2);
        const allocSenses = montoEfectivo.minus(allocCommission).toDecimalPlaces(2);

        psychGrossIncome = psychGrossIncome.plus(montoEfectivo);
        psychCommissionAmount = psychCommissionAmount.plus(allocCommission);
        psychSensesAmount = psychSensesAmount.plus(allocSenses);
      }

      if (psychGrossIncome.gt(0)) {
        const effectiveRate = psychCommissionAmount.dividedBy(psychGrossIncome).times(100).toDecimalPlaces(2);

        await tx.psychologistCommission.create({
          data: {
            grossIncome: psychGrossIncome,
            commissionRate: effectiveRate,
            commissionAmount: psychCommissionAmount,
            sensesAmount: psychSensesAmount,
            taxAmount: 0,
            monthlyCloseId: monthlyClose.id,
            psychologistId: psychId,
            paymentStatus: "PENDING",
          }
        });
        totalIncome = totalIncome.plus(psychGrossIncome);
      }
    }

    const closingBalance = totalIncome.minus(totalExpense);

    const updatedClose = await tx.accountingMonthlyClose.update({
      where: { id: monthlyClose.id },
      data: { 
        totalIncome,
        totalExpense,
        closingBalance,
      },
    });

    // Auditoria creacion
    await tx.accountingAuditLog.create({
      data: {
        entityType: "AccountingMonthlyClose",
        entityId: monthlyClose.id,
        action: "CREATE",
        performedById: submittedById,
        previousData: {},
        newData: { status: "PENDING_REVIEW" },
        reason: "Generación de cierre y comisiones",
      }
    });

    return updatedClose;
  });
};

export const approveMonthlyCloseService = async (monthlyCloseId: string, reviewedById: string) => {
  return await prisma.$transaction(async (tx) => {
    const close = await tx.accountingMonthlyClose.findUnique({
      where: { id: monthlyCloseId },
    });

    if (!close) throw new AppError("Cierre mensual no encontrado", 404);
    if (close.status !== "PENDING_REVIEW") {
      throw new AppError("Solo un cierre en revisión puede ser aprobado", 400);
    }

    const updatedClose = await tx.accountingMonthlyClose.update({
      where: { id: monthlyCloseId },
      data: {
        status: "APPROVED",
        reviewedById,
        reviewedAt: new Date(),
      }
    });

    await tx.psychologistCommission.updateMany({
      where: { monthlyCloseId, paymentStatus: "PENDING" },
      data: { paymentStatus: "READY_FOR_PAYMENT" },
    });

    await tx.accountingAuditLog.create({
      data: {
        entityType: "AccountingMonthlyClose",
        entityId: monthlyCloseId,
        action: "APPROVE",
        performedById: reviewedById,
        previousData: { status: "PENDING_REVIEW" },
        newData: { status: "APPROVED" },
        reason: "Cierre mensual aprobado",
      }
    });

    return updatedClose;
  });
};

export const getMonthlyCloseByIdService = async (id: string) => {
  const close = await prisma.accountingMonthlyClose.findUnique({
    where: { id },
    include: {
      submittedBy: { select: { id: true, firstName: true, lastName: true } },
      reviewedBy: { select: { id: true, firstName: true, lastName: true } },
      closedBy: { select: { id: true, firstName: true, lastName: true } },
    }
  });

  if (!close) throw new AppError("Cierre mensual no encontrado", 404);
  return close;
};

import type { ListMonthlyClosesInput } from "./schema";

export const listMonthlyClosesService = async (params: ListMonthlyClosesInput) => {
  const { year, month, status, page, take } = params;
  const skip = (page - 1) * take;

  const where: Prisma.AccountingMonthlyCloseWhereInput = {};
  if (year) where.year = year;
  if (month) where.month = month;
  if (status) where.status = status;

  const [data, total] = await Promise.all([
    prisma.accountingMonthlyClose.findMany({
      where,
      skip,
      take,
      orderBy: [{ year: "desc" }, { month: "desc" }],
      include: {
        submittedBy: { select: { id: true, firstName: true, lastName: true } },
      }
    }),
    prisma.accountingMonthlyClose.count({ where }),
  ]);

  return {
    data,
    meta: {
      total,
      page,
      take,
      totalPages: Math.ceil(total / take),
    }
  };
};

export const closeMonthlyCloseService = async (monthlyCloseId: string, closedById: string) => {
  return await prisma.$transaction(async (tx) => {
    const close = await tx.accountingMonthlyClose.findUnique({
      where: { id: monthlyCloseId },
    });

    if (!close) throw new AppError("Cierre mensual no encontrado", 404);
    if (close.status !== "APPROVED") {
      throw new AppError("Solo un cierre aprobado puede cerrarse definitivamente", 400);
    }

    const updatedClose = await tx.accountingMonthlyClose.update({
      where: { id: monthlyCloseId },
      data: {
        status: "CLOSED",
        closedById,
        closedAt: new Date(),
      }
    });

    await tx.accountingAuditLog.create({
      data: {
        entityType: "AccountingMonthlyClose",
        entityId: monthlyCloseId,
        action: "CLOSE",
        performedById: closedById,
        previousData: { status: "APPROVED" },
        newData: { status: "CLOSED" },
        reason: "Cierre mensual finalizado definitivamente",
      }
    });

    return updatedClose;
  });
};
