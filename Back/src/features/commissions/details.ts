import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import { CLINICAL_PROVIDERS } from "../../common/auth/roleAccess";
import type { GetCommissionsReportDetailsInput } from "./schema";
import {
  VALID_COMMISSION_INCOME_STATUSES,
  findApplicableCommissionRate,
  calculateAllocationCommission,
  formatReceiptLabel,
} from "./calculations";

export interface CommissionPaymentDetail {
  allocationId: string;
  incomeId: string;
  receiptLabel: string;
  paidAt: string;
  collectedAmount: string;
  refundedAmount: string;
  grossIncome: string;
  rateId: string | null;
  percentage: string | null;
  rateValidFrom: string | null;
  rateValidTo: string | null;
  commissionAmount: string | null;
  clinicNetAmount: string | null;
  calculationStatus: "CALCULATED" | "MISSING_COMMISSION_RATE";
}

export interface AppointmentCommissionDetail {
  appointmentId: string;
  appointmentDate: string;
  serviceName: string | null;
  calculationStatus: "CALCULATED" | "MISSING_COMMISSION_RATE";
  collectedAmount: string;
  refundedAmount: string;
  grossIncome: string;
  commissionAmount: string | null;
  clinicNetAmount: string | null;
  payments: CommissionPaymentDetail[];
}

export interface CommissionDetailWarning {
  code: string;
  appointmentId: string;
  allocationId: string;
  paidAt: string;
  message: string;
}

export const getCommissionsReportDetailsService = async (
  params: GetCommissionsReportDetailsInput
) => {
  const from = new Date(params.from);
  const to = new Date(params.to);
  const page = params.page ? Number(params.page) : 1;
  const take = params.take ? Number(params.take) : 20;

  return await prisma.$transaction(async (tx) => {
    // 1. Validar existencia del usuario
    const user = await tx.user.findUnique({
      where: { id: params.psychologistId },
      include: {
        roles: {
          include: {
            role: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError("El usuario solicitado no existe", 404);
    }

    // Validar que corresponda a un profesional clínico soportado por el reporte
    const isClinicalProvider = user.roles.some((r) =>
      CLINICAL_PROVIDERS.includes(r.role.name as any)
    );
    if (!isClinicalProvider) {
      throw new AppError(
        "El usuario seleccionado no corresponde a un profesional clínico soportado",
        400
      );
    }

    // 2. Obtener todas las tasas de comisión del psicólogo ordenadas por validFrom desc
    const rates = await tx.psychologistCommissionRate.findMany({
      where: { psychologistId: params.psychologistId },
      orderBy: { validFrom: "desc" },
    });

    // 3. Obtener todas las asignaciones válidas dentro del periodo
    const allocations = await tx.accountingIncomeAllocation.findMany({
      where: {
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
        appointment: {
          userId: params.psychologistId,
        },
      },
      include: {
        income: true,
        appointment: {
          include: {
            accountingService: true,
          },
        },
      },
    });

    // 4. Agrupar por cita
    const appointmentAllocationsMap = new Map<string, typeof allocations>();
    for (const alloc of allocations) {
      const amount = alloc.amount;
      const refundedAmount = alloc.refundedAmount || new Prisma.Decimal(0);
      const montoEfectivo = amount.minus(refundedAmount);

      // Excluir asignaciones cuyo importe efectivo sea <= 0
      if (montoEfectivo.lte(0)) {
        continue;
      }

      const appointmentId = alloc.appointmentId;
      if (!appointmentAllocationsMap.has(appointmentId)) {
        appointmentAllocationsMap.set(appointmentId, []);
      }
      appointmentAllocationsMap.get(appointmentId)!.push(alloc);
    }

    const warnings: CommissionDetailWarning[] = [];
    const appointmentList: AppointmentCommissionDetail[] = [];

    let summaryCollectedAmount = new Prisma.Decimal(0);
    let summaryRefundedAmount = new Prisma.Decimal(0);
    let summaryGrossIncome = new Prisma.Decimal(0);
    let summaryCommissionAmount = new Prisma.Decimal(0);
    let summaryClinicNetAmount = new Prisma.Decimal(0);
    let summaryHasMissingRate = false;

    for (const [appointmentId, appAllocations] of appointmentAllocationsMap.entries()) {
      const firstAlloc = appAllocations[0];
      const appointment = firstAlloc.appointment;

      const serviceName =
        appointment.accountingService?.name ||
        firstAlloc.serviceNameSnapshot ||
        null;

      let appCollected = new Prisma.Decimal(0);
      let appRefunded = new Prisma.Decimal(0);
      let appGross = new Prisma.Decimal(0);
      let appCommission = new Prisma.Decimal(0);
      let appClinicNet = new Prisma.Decimal(0);
      let appHasMissingRate = false;

      const payments: CommissionPaymentDetail[] = [];

      for (const alloc of appAllocations) {
        const paidAt = alloc.income.paidAt;
        const applicableRate = findApplicableCommissionRate(rates, paidAt);

        const amount = alloc.amount;
        const refundedAmountRaw = alloc.refundedAmount || new Prisma.Decimal(0);
        const grossIncome = amount.minus(refundedAmountRaw);

        appCollected = appCollected.plus(amount);
        appRefunded = appRefunded.plus(refundedAmountRaw);
        appGross = appGross.plus(grossIncome);

        summaryCollectedAmount = summaryCollectedAmount.plus(amount);
        summaryRefundedAmount = summaryRefundedAmount.plus(refundedAmountRaw);
        summaryGrossIncome = summaryGrossIncome.plus(grossIncome);

        const receiptLabel = formatReceiptLabel(
          alloc.income.series,
          alloc.income.receiptNumber
        );

        if (!applicableRate) {
          appHasMissingRate = true;
          summaryHasMissingRate = true;

          warnings.push({
            code: "MISSING_COMMISSION_RATE",
            appointmentId: alloc.appointmentId,
            allocationId: alloc.id,
            paidAt: paidAt.toISOString(),
            message:
              "No se encontró una tasa de comisión aplicable para el cobro en la fecha indicada",
          });

          payments.push({
            allocationId: alloc.id,
            incomeId: alloc.incomeId,
            receiptLabel,
            paidAt: paidAt.toISOString(),
            collectedAmount: amount.toFixed(2),
            refundedAmount: refundedAmountRaw.toFixed(2),
            grossIncome: grossIncome.toFixed(2),
            rateId: null,
            percentage: null,
            rateValidFrom: null,
            rateValidTo: null,
            commissionAmount: null,
            clinicNetAmount: null,
            calculationStatus: "MISSING_COMMISSION_RATE",
          });
        } else {
          const { commissionAmount, clinicNetAmount } =
            calculateAllocationCommission(
              amount,
              refundedAmountRaw,
              applicableRate.percentage
            );

          appCommission = appCommission.plus(commissionAmount);
          appClinicNet = appClinicNet.plus(clinicNetAmount);

          summaryCommissionAmount = summaryCommissionAmount.plus(commissionAmount);
          summaryClinicNetAmount = summaryClinicNetAmount.plus(clinicNetAmount);

          payments.push({
            allocationId: alloc.id,
            incomeId: alloc.incomeId,
            receiptLabel,
            paidAt: paidAt.toISOString(),
            collectedAmount: amount.toFixed(2),
            refundedAmount: refundedAmountRaw.toFixed(2),
            grossIncome: grossIncome.toFixed(2),
            rateId: applicableRate.id,
            percentage: applicableRate.percentage.toFixed(2),
            rateValidFrom: applicableRate.validFrom.toISOString(),
            rateValidTo: applicableRate.validTo
              ? applicableRate.validTo.toISOString()
              : null,
            commissionAmount: commissionAmount.toFixed(2),
            clinicNetAmount: clinicNetAmount.toFixed(2),
            calculationStatus: "CALCULATED",
          });
        }
      }

      // Ordenar pagos por paidAt y allocationId
      payments.sort((a, b) => {
        const timeA = new Date(a.paidAt).getTime();
        const timeB = new Date(b.paidAt).getTime();
        if (timeA !== timeB) return timeA - timeB;
        return a.allocationId.localeCompare(b.allocationId);
      });

      appointmentList.push({
        appointmentId,
        appointmentDate: appointment.startDate.toISOString(),
        serviceName,
        calculationStatus: appHasMissingRate
          ? "MISSING_COMMISSION_RATE"
          : "CALCULATED",
        collectedAmount: appCollected.toFixed(2),
        refundedAmount: appRefunded.toFixed(2),
        grossIncome: appGross.toFixed(2),
        commissionAmount: appHasMissingRate ? null : appCommission.toFixed(2),
        clinicNetAmount: appHasMissingRate ? null : appClinicNet.toFixed(2),
        payments,
      });
    }

    // Ordenar citas por appointmentDate y appointmentId
    appointmentList.sort((a, b) => {
      const timeA = new Date(a.appointmentDate).getTime();
      const timeB = new Date(b.appointmentDate).getTime();
      if (timeA !== timeB) return timeA - timeB;
      return a.appointmentId.localeCompare(b.appointmentId);
    });

    const total = appointmentList.length;
    const totalPages = Math.ceil(total / take);
    const skip = (page - 1) * take;
    const paginatedData = appointmentList.slice(skip, skip + take);

    return {
      psychologist: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
      },
      period: {
        from: params.from,
        to: params.to,
        timeZone: "America/Lima",
        currency: "PEN",
      },
      data: paginatedData,
      summary: {
        calculationStatus: summaryHasMissingRate
          ? "MISSING_COMMISSION_RATE"
          : "CALCULATED",
        paidAppointmentsCount: total,
        collectedAmount: summaryCollectedAmount.toFixed(2),
        refundedAmount: summaryRefundedAmount.toFixed(2),
        grossIncome: summaryGrossIncome.toFixed(2),
        commissionAmount: summaryHasMissingRate
          ? null
          : summaryCommissionAmount.toFixed(2),
        clinicNetAmount: summaryHasMissingRate
          ? null
          : summaryClinicNetAmount.toFixed(2),
      },
      warnings,
      meta: {
        page,
        take,
        total,
        totalPages,
      },
    };
  });
};
