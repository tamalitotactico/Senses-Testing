import { Prisma } from "@prisma/client";
import { AppError } from "../../common/utils";

type TransactionClient = Prisma.TransactionClient;

/** Each original allocation is retired at its own amount, in one statement. */
export const refundIncomeAllocationsTx = async (
  tx: TransactionClient,
  incomeId: string
) => {
  await tx.$executeRaw`
    UPDATE "AccountingIncomeAllocation"
    SET "refundedAmount" = "amount",
        "status" = 'REFUNDED'::"AccountingIncomeAllocationStatus",
        "updatedAt" = ${new Date()}
    WHERE "incomeId" = ${incomeId}
  `;
};

export type AgreedAmountAdjustment = {
  previousAmount: Prisma.Decimal;
  newAmount: Prisma.Decimal;
};

export const increaseAgreedAmountsTx = async (
  tx: TransactionClient,
  adjustments: ReadonlyMap<string, AgreedAmountAdjustment>,
  performedById: string,
  correctedIncomeId?: string
) => {
  if (adjustments.size === 0) return;
  const entries = [...adjustments];
  const rows = entries.map(([id, adjustment]) =>
    Prisma.sql`(${id}, ${adjustment.newAmount.toFixed(2)}::numeric)`
  );
  const changed = await tx.$executeRaw`
    UPDATE "Appointment" AS appointment
    SET "agreedAmount" = adjustment.amount, "updatedAt" = ${new Date()}
    FROM (VALUES ${Prisma.join(rows)}) AS adjustment(id, amount)
    WHERE appointment.id = adjustment.id
  `;
  if (changed !== entries.length) {
    throw new AppError("Una o más citas no existen", 404);
  }
  await tx.accountingAuditLog.createMany({
    data: entries.map(([appointmentId, adjustment]) => ({
      entityType: "Appointment",
      entityId: appointmentId,
      action: "BILLING_AMOUNT_INCREASED_BY_CORRECTION",
      performedById,
      previousData: { agreedAmount: adjustment.previousAmount.toFixed(2) },
      newData: {
        agreedAmount: adjustment.newAmount.toFixed(2),
        correctedIncomeId: correctedIncomeId ?? null,
      },
    })),
  });
};

/** Aggregate only the affected appointments and update changed statuses in one trip. */
export const syncAppointmentPaymentStatusesTx = async (
  tx: TransactionClient,
  appointmentIds: Iterable<string>
) => {
  const ids = [...new Set(appointmentIds)];
  if (ids.length === 0) return;
  const [result] = await tx.$queryRaw<{ appointmentCount: number }[]>(Prisma.sql`
    WITH balances AS (
      SELECT appointment.id, appointment."agreedAmount",
        COALESCE(SUM(CASE
          WHEN allocation.status <> 'REFUNDED'
            AND income.status IN ('ISSUED', 'CANCELLATION_REQUESTED',
                                  'CORRECTION_REQUESTED', 'PARTIALLY_REFUNDED')
          THEN GREATEST(0, allocation.amount - allocation."refundedAmount")
          ELSE 0 END), 0) AS paid,
        COALESCE(BOOL_OR(allocation.status = 'REFUND_PENDING'
          OR income.status IN ('CANCELLATION_REQUESTED', 'CORRECTION_REQUESTED')),
          FALSE) AS pending,
        COALESCE(BOOL_OR(allocation."refundedAmount" > 0
          OR allocation.status = 'REFUNDED'
          OR income.status IN ('CANCELED', 'CORRECTED', 'REFUNDED')),
          FALSE) AS refunded
      FROM "Appointment" AS appointment
      LEFT JOIN "AccountingIncomeAllocation" AS allocation
        ON allocation."appointmentId" = appointment.id
      LEFT JOIN "AccountingIncome" AS income ON income.id = allocation."incomeId"
      WHERE appointment.id IN (${Prisma.join(ids)})
      GROUP BY appointment.id
    ), desired AS (
      SELECT id, (CASE
        WHEN pending THEN 'REFUND_PENDING'
        WHEN paid <= 0 THEN CASE WHEN refunded THEN 'REFUNDED' ELSE 'UNPAID' END
        WHEN "agreedAmount" IS NULL OR paid < "agreedAmount" THEN 'PARTIALLY_PAID'
        ELSE 'PAID'
      END)::"AppointmentPaymentStatus" AS status
      FROM balances
    ), updated AS (
      UPDATE "Appointment" AS appointment
      SET "paymentStatus" = desired.status, "updatedAt" = ${new Date()}
      FROM desired
      WHERE appointment.id = desired.id
        AND appointment."paymentStatus" IS DISTINCT FROM desired.status
      RETURNING appointment.id
    )
    SELECT COUNT(*)::int AS "appointmentCount" FROM balances
  `);
  if (result.appointmentCount !== ids.length) {
    throw new AppError("La cita no existe", 404);
  }
};
