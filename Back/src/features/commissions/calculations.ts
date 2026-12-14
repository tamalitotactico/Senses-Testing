import { Prisma, AccountingIncomeStatus } from "@prisma/client";

export const VALID_COMMISSION_INCOME_STATUSES: AccountingIncomeStatus[] = [
  AccountingIncomeStatus.ISSUED,
  AccountingIncomeStatus.CANCELLATION_REQUESTED,
  AccountingIncomeStatus.CORRECTION_REQUESTED,
  AccountingIncomeStatus.PARTIALLY_REFUNDED,
];

export interface CommissionRateCandidate {
  id: string;
  percentage: Prisma.Decimal;
  validFrom: Date;
  validTo: Date | null;
}

/**
 * Encuentra la tasa de comisión aplicable para un cobro según su fecha de pago (paidAt).
 * Regla: validFrom <= paidAt && (!validTo || paidAt < validTo)
 */
export const findApplicableCommissionRate = <T extends CommissionRateCandidate>(
  rates: T[],
  paidAt: Date
): T | undefined => {
  return rates.find(
    (r) => r.validFrom <= paidAt && (!r.validTo || paidAt < r.validTo)
  );
};

/**
 * Realiza el cálculo matemático de comisiones para una asignación específica.
 * - montoEfectivo = collectedAmount - refundedAmount
 * - commissionAmount = round(montoEfectivo * percentage / 100, 2)
 * - clinicNetAmount = montoEfectivo - commissionAmount
 */
export const calculateAllocationCommission = (
  collectedAmount: Prisma.Decimal,
  refundedAmountRaw: Prisma.Decimal | null | undefined,
  percentage: Prisma.Decimal
) => {
  const refundedAmount = refundedAmountRaw || new Prisma.Decimal(0);
  const grossIncome = collectedAmount.minus(refundedAmount);
  const commissionAmount = grossIncome
    .times(percentage)
    .dividedBy(100)
    .toDecimalPlaces(2);
  const clinicNetAmount = grossIncome.minus(commissionAmount).toDecimalPlaces(2);

  return {
    collectedAmount,
    refundedAmount,
    grossIncome,
    commissionAmount,
    clinicNetAmount,
  };
};

/**
 * Formatea el identificador legible del comprobante.
 * Ejemplo: REC-001 y 1 -> REC-001-000001
 */
export const formatReceiptLabel = (
  series: string,
  receiptNumber: number
): string => {
  return `${series}-${receiptNumber.toString().padStart(6, "0")}`;
};
