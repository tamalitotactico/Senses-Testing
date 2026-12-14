import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma";
import type { GetCommissionsReportInput } from "./schema";
import {
  VALID_COMMISSION_INCOME_STATUSES,
  findApplicableCommissionRate,
  calculateAllocationCommission,
  formatReceiptLabel,
} from "./calculations";

export const getCommissionsReportService = async (params: GetCommissionsReportInput) => {
  const from = new Date(params.from);
  const to = new Date(params.to);
  const page = params.page ? Number(params.page) : 1;
  const take = params.take ? Number(params.take) : 20;

  // 1. Fetch all valid allocations in the period
  const allocationsWhere: any = {
    income: {
      paidAt: {
        gte: from,
        lt: to,
      },
      status: {
        in: VALID_COMMISSION_INCOME_STATUSES,
      },
    },
    status: {
      not: "REFUNDED",
    },
  };

  if (params.psychologistId) {
    allocationsWhere.appointment = {
      userId: params.psychologistId,
    };
  }

  const allocations = await prisma.accountingIncomeAllocation.findMany({
    where: allocationsWhere,
    include: {
      income: true,
      appointment: {
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              dni: true,
            }
          }
        }
      }
    },
  });

  // Group by psychologist
  const psychMap = new Map<string, typeof allocations>();
  for (const alloc of allocations) {
    if (!alloc.appointment || !alloc.appointment.user) continue;

    const psychId = alloc.appointment.user.id;
    if (!psychMap.has(psychId)) {
      psychMap.set(psychId, []);
    }
    psychMap.get(psychId)!.push(alloc);
  }

  const psychIds = Array.from(psychMap.keys());
  const allRates = await prisma.psychologistCommissionRate.findMany({
    where: { psychologistId: { in: psychIds } },
    orderBy: { validFrom: "desc" },
  });
  const ratesByPsych = new Map<string, typeof allRates>();
  for (const rate of allRates) {
    if (!ratesByPsych.has(rate.psychologistId)) {
      ratesByPsych.set(rate.psychologistId, []);
    }
    ratesByPsych.get(rate.psychologistId)!.push(rate);
  }

  const allData: any[] = [];
  const allWarnings: any[] = [];
  let summaryGrossIncome = new Prisma.Decimal(0);
  let summaryKnownCommission = new Prisma.Decimal(0);
  let summaryKnownClinicNet = new Prisma.Decimal(0);
  let summaryUnresolvedGross = new Prisma.Decimal(0);
  let summaryPaidAppointmentsCount = 0;
  let hasAnyMissingRate = false;

  for (const [psychId, psychAllocations] of psychMap.entries()) {
    const psychInfo = psychAllocations[0].appointment.user;
    const rates = ratesByPsych.get(psychId) || [];

    let psychTotalGross = new Prisma.Decimal(0);
    let psychKnownCommission = new Prisma.Decimal(0);
    let psychKnownClinicNet = new Prisma.Decimal(0);
    let psychUnresolvedGross = new Prisma.Decimal(0);
    const paidAppointmentIds = new Set<string>();

    const rateBreakdownMap = new Map<string, any>();
    let missingRate = false;
    const psychWarnings: any[] = [];

    for (const alloc of psychAllocations) {
      const amount = alloc.amount;
      const refundedAmount = alloc.refundedAmount || new Prisma.Decimal(0);
      const montoEfectivo = amount.minus(refundedAmount);

      if (montoEfectivo.lte(0)) continue;

      paidAppointmentIds.add(alloc.appointmentId);
      psychTotalGross = psychTotalGross.plus(montoEfectivo);

      const paidAt = alloc.income.paidAt;
      const applicableRate = findApplicableCommissionRate(rates, paidAt);

      if (!applicableRate) {
        missingRate = true;
        psychUnresolvedGross = psychUnresolvedGross.plus(montoEfectivo);
        const receiptLabel = formatReceiptLabel(
          alloc.income.series,
          alloc.income.receiptNumber
        );
        const warningItem = {
          code: "MISSING_COMMISSION_RATE",
          psychologistId: psychId,
          appointmentId: alloc.appointmentId,
          allocationId: alloc.id,
          receiptLabel,
          paidAt: paidAt.toISOString(),
          message: "No se encontró una tasa de comisión aplicable para el cobro en la fecha indicada",
        };
        psychWarnings.push(warningItem);
        allWarnings.push(warningItem);
        continue;
      }

      const { commissionAmount: allocCommission, clinicNetAmount: allocClinicNet } =
        calculateAllocationCommission(amount, refundedAmount, applicableRate.percentage);

      psychKnownCommission = psychKnownCommission.plus(allocCommission);
      psychKnownClinicNet = psychKnownClinicNet.plus(allocClinicNet);

      const rateId = applicableRate.id;
      if (!rateBreakdownMap.has(rateId)) {
        rateBreakdownMap.set(rateId, {
          percentage: applicableRate.percentage.toFixed(2),
          validFrom: applicableRate.validFrom.toISOString(),
          validTo: applicableRate.validTo ? applicableRate.validTo.toISOString() : null,
          grossIncome: new Prisma.Decimal(0),
          commissionAmount: new Prisma.Decimal(0),
        });
      }
      const breakdown = rateBreakdownMap.get(rateId)!;
      breakdown.grossIncome = breakdown.grossIncome.plus(montoEfectivo);
      breakdown.commissionAmount = breakdown.commissionAmount.plus(allocCommission);
    }

    const paidAppointmentsCount = paidAppointmentIds.size;
    if (paidAppointmentsCount === 0) continue;

    const rateBreakdown = Array.from(rateBreakdownMap.values()).map(b => ({
      ...b,
      grossIncome: b.grossIncome.toFixed(2),
      commissionAmount: b.commissionAmount.toFixed(2),
    }));

    if (missingRate) {
      hasAnyMissingRate = true;
      allData.push({
        psychologist: {
          id: psychInfo.id,
          firstName: psychInfo.firstName,
          lastName: psychInfo.lastName,
          document: psychInfo.dni,
        },
        paidAppointmentsCount,
        grossIncome: psychTotalGross.toFixed(2),
        commissionAmount: null,
        clinicNetAmount: null,
        calculationStatus: "MISSING_COMMISSION_RATE",
        knownCommissionAmount: psychKnownCommission.toFixed(2),
        knownClinicNetAmount: psychKnownClinicNet.toFixed(2),
        unresolvedGrossIncome: psychUnresolvedGross.toFixed(2),
        rateBreakdown,
        warnings: psychWarnings,
      });
    } else {
      allData.push({
        psychologist: {
          id: psychInfo.id,
          firstName: psychInfo.firstName,
          lastName: psychInfo.lastName,
          document: psychInfo.dni,
        },
        paidAppointmentsCount,
        grossIncome: psychTotalGross.toFixed(2),
        commissionAmount: psychKnownCommission.toFixed(2),
        clinicNetAmount: psychKnownClinicNet.toFixed(2),
        calculationStatus: "CALCULATED",
        knownCommissionAmount: psychKnownCommission.toFixed(2),
        knownClinicNetAmount: psychKnownClinicNet.toFixed(2),
        unresolvedGrossIncome: "0.00",
        rateBreakdown,
      });
    }

    summaryGrossIncome = summaryGrossIncome.plus(psychTotalGross);
    summaryKnownCommission = summaryKnownCommission.plus(psychKnownCommission);
    summaryKnownClinicNet = summaryKnownClinicNet.plus(psychKnownClinicNet);
    summaryUnresolvedGross = summaryUnresolvedGross.plus(psychUnresolvedGross);
    summaryPaidAppointmentsCount += paidAppointmentsCount;
  }

  allData.sort((a, b) => {
    if (a.psychologist && b.psychologist) {
      return a.psychologist.firstName.localeCompare(b.psychologist.firstName);
    }
    return 0;
  });

  const totalItems = allData.length;
  const skipParams = (page - 1) * take;
  const paginatedData = allData.slice(skipParams, skipParams + take);

  return {
    data: paginatedData,
    summary: {
      calculationStatus: hasAnyMissingRate
        ? "MISSING_COMMISSION_RATE"
        : "CALCULATED",
      grossIncome: summaryGrossIncome.toFixed(2),
      commissionAmount: hasAnyMissingRate ? null : summaryKnownCommission.toFixed(2),
      clinicNetAmount: hasAnyMissingRate ? null : summaryKnownClinicNet.toFixed(2),
      knownCommissionAmount: summaryKnownCommission.toFixed(2),
      knownClinicNetAmount: summaryKnownClinicNet.toFixed(2),
      unresolvedGrossIncome: summaryUnresolvedGross.toFixed(2),
      paidAppointmentsCount: summaryPaidAppointmentsCount,
    },
    warnings: allWarnings,
    meta: {
      page,
      take,
      total: totalItems,
      totalPages: Math.ceil(totalItems / take),
    }
  };
};
