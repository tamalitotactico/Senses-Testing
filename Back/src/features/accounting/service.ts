import { randomUUID } from "node:crypto";
import {
  AccountingIncomeAllocationStatus,
  AccountingIncomeStatus,
  AccountingExpenseStatus,
  AccountingMonthlyCloseStatus,
  AccountingSequenceType,
  AppointmentPaymentStatus,
  AppointmentStatus,
  Prisma,
  ReceiptChangeStatus,
  ReceiptChangeType,
} from "@prisma/client";
import prisma from "../../lib/prisma";
import { AppError } from "../../common/utils";
import type {
  AccountingBalanceInput,
  ConfigureAppointmentBillingInput,
  CreateAccountingServiceInput,
  CreateIncomeChangeRequestInput,
  CreateIncomeInput,
  DailyIncomeRegisterInput,
  ListIncomeChangeRequestsInput,
  ListIncomesInput,
  ReviewIncomeChangeRequestInput,
} from "./schema";
import { buildIncomeReceiptPdf } from "./receiptPdf";
import { validateOperationInOpenPeriod } from "./monthlyClose";
import { getIncomeDetailsBatchTx } from "./incomeDetails";
import { getIncomeCreationContextTx } from "./incomeValidation";
import {
  increaseAgreedAmountsTx,
  refundIncomeAllocationsTx,
  syncAppointmentPaymentStatusesTx as syncAppointmentPaymentStatuses,
} from "./incomeWrites";

type TransactionClient = Prisma.TransactionClient;

// Only the identity, contact and appointment billing fields needed at the cash desk.
export const getPatientBillingContextService = async (patientId: string) => {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: {
      id: true, firstName: true, lastName: true, dni: true, phoneNumber: true,
      parentFullName: true, parentDni: true, parentPhoneNumber: true,
      clinicalHistory: { select: { displayInt: true } },
      appointments: {
        orderBy: { startDate: "desc" },
        select: {
          id: true, startDate: true, status: true, paymentStatus: true, type: true,
          agreedAmount: true, accountingServiceId: true,
          accountingService: { select: { name: true } },
          user: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });
  if (!patient) throw new AppError("Paciente no encontrado", 404);
  const { clinicalHistory, appointments, ...identity } = patient;
  return {
    patient: { ...identity, clinicalHistoryNumber: clinicalHistory.displayInt },
    appointments: appointments.map(({ user, accountingService, accountingServiceId, agreedAmount, ...appointment }) => ({
      ...appointment,
      psychologistName: `${user.firstName} ${user.lastName}`,
      serviceId: accountingServiceId,
      serviceName: accountingService?.name ?? null,
      agreedAmount: agreedAmount === null ? null : Number(agreedAmount),
    })),
  };
};

type CreateIncomeTxOptions = {
  excludeIncomeId?: string;
  allowAgreedAmountIncreaseForAppointmentIds?: ReadonlySet<string>;
};

const EFFECTIVE_INCOME_STATUSES: AccountingIncomeStatus[] = [
  AccountingIncomeStatus.ISSUED,
  AccountingIncomeStatus.CANCELLATION_REQUESTED,
  AccountingIncomeStatus.CORRECTION_REQUESTED,
  AccountingIncomeStatus.PARTIALLY_REFUNDED,
];

const DEFAULT_INCOME_SERIES = "B001";
// Keep the original deadline; reduce database round trips instead of extending it.
const ACCOUNTING_TRANSACTION_TIMEOUT_MS = 5_000;

const runSerializable = async <T>(
  operation: (tx: TransactionClient) => Promise<T>,
  maxAttempts = 3
) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: ACCOUNTING_TRANSACTION_TIMEOUT_MS,
      });
    } catch (error) {
      const shouldRetry =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === "P2034" ||
          (error.code === "P2010" &&
            (error.meta?.code === "40001" || error.meta?.code === "40P01"))) &&
        attempt < maxAttempts;
      if (!shouldRetry) {
        throw error;
      }
    }
  }

  throw new AppError("No se pudo completar la operación contable", 409);
};

const incomeDetailsInclude = {
  patient: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      dni: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
    },
  },
  allocations: {
    orderBy: { createdAt: "asc" as const },
    include: {
      appointment: {
        select: {
          id: true,
          startDate: true,
          endDate: true,
          status: true,
          paymentStatus: true,
          agreedAmount: true,
          patientId: true,
          accountingService: {
            select: { id: true, code: true, name: true },
          },
          user: {
            select: { id: true, firstName: true, lastName: true },
          },
          office: {
            select: {
              name: true,
              location: {
                select: { name: true, address: true },
              },
            },
          },
        },
      },
    },
  },
  changeRequests: {
    orderBy: { createdAt: "desc" as const },
    include: {
      requestedBy: {
        select: { id: true, firstName: true, lastName: true },
      },
      reviewedBy: {
        select: { id: true, firstName: true, lastName: true },
      },
    },
  },
} satisfies Prisma.AccountingIncomeInclude;

export type IncomeDetails = Prisma.AccountingIncomeGetPayload<{
  include: typeof incomeDetailsInclude;
}>;

const decimal = (value: Prisma.Decimal.Value) =>
  new Prisma.Decimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

const zero = () => decimal(0);

const sumDecimals = (values: Prisma.Decimal[]) =>
  values.reduce((sum, value) => sum.plus(value), zero());

const isEffectiveIncome = (status: AccountingIncomeStatus) =>
  EFFECTIVE_INCOME_STATUSES.includes(status);

type PaymentAllocation = {
  amount: Prisma.Decimal;
  refundedAmount: Prisma.Decimal;
  status: AccountingIncomeAllocationStatus;
  income: { status: AccountingIncomeStatus };
};

const activeAllocationAmount = (allocation: PaymentAllocation) => {
  if (
    allocation.status === AccountingIncomeAllocationStatus.REFUNDED ||
    !isEffectiveIncome(allocation.income.status)
  ) {
    return zero();
  }

  return Prisma.Decimal.max(
    zero(),
    allocation.amount.minus(allocation.refundedAmount)
  );
};

const resolvePaymentStatus = ({
  agreedAmount,
  paidAmount,
  refundPending,
  hasRefundHistory,
}: {
  agreedAmount: Prisma.Decimal | null;
  paidAmount: Prisma.Decimal;
  refundPending: boolean;
  hasRefundHistory: boolean;
}): AppointmentPaymentStatus => {
  if (refundPending) {
    return AppointmentPaymentStatus.REFUND_PENDING;
  }

  if (paidAmount.lte(0)) {
    return hasRefundHistory
      ? AppointmentPaymentStatus.REFUNDED
      : AppointmentPaymentStatus.UNPAID;
  }

  if (!agreedAmount || paidAmount.lt(agreedAmount)) {
    return AppointmentPaymentStatus.PARTIALLY_PAID;
  }

  return AppointmentPaymentStatus.PAID;
};

const summarizeAppointmentPayments = (appointment: {
  agreedAmount: Prisma.Decimal | null;
  incomeAllocations: PaymentAllocation[];
}) => {
  const paidAmount = sumDecimals(
    appointment.incomeAllocations.map(activeAllocationAmount)
  );
  const refundedAmount = sumDecimals(
    appointment.incomeAllocations.map((allocation) =>
      decimal(allocation.refundedAmount)
    )
  );
  const refundPending = appointment.incomeAllocations.some(
    (allocation) =>
      allocation.status === AccountingIncomeAllocationStatus.REFUND_PENDING ||
      allocation.income.status ===
        AccountingIncomeStatus.CANCELLATION_REQUESTED ||
      allocation.income.status === AccountingIncomeStatus.CORRECTION_REQUESTED
  );
  const hasRefundHistory = appointment.incomeAllocations.some(
    (allocation) =>
      allocation.refundedAmount.gt(0) ||
      allocation.status === AccountingIncomeAllocationStatus.REFUNDED ||
      ([
        AccountingIncomeStatus.CANCELED,
        AccountingIncomeStatus.CORRECTED,
        AccountingIncomeStatus.REFUNDED,
      ] as AccountingIncomeStatus[]).includes(allocation.income.status)
  );
  const paymentStatus = resolvePaymentStatus({
    agreedAmount: appointment.agreedAmount,
    paidAmount,
    refundPending,
    hasRefundHistory,
  });
  const pendingAmount = appointment.agreedAmount
    ? Prisma.Decimal.max(zero(), appointment.agreedAmount.minus(paidAmount))
    : null;

  return { paidAmount, refundedAmount, pendingAmount, paymentStatus };
};

const getAppointmentPaymentSummaryTx = async (
  tx: TransactionClient,
  appointmentId: string
) => {
  const appointment = await tx.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      accountingService: {
        select: {
          id: true,
          code: true,
          name: true,
          defaultPrice: true,
        },
      },
      patient: {
        select: { id: true, firstName: true, lastName: true, dni: true },
      },
      user: {
        select: { id: true, firstName: true, lastName: true },
      },
      incomeAllocations: {
        orderBy: { createdAt: "asc" },
        include: {
          income: {
            select: {
              id: true,
              series: true,
              receiptNumber: true,
              paidAt: true,
              paymentMethod: true,
              status: true,
              totalAmount: true,
            },
          },
        },
      },
    },
  });

  if (!appointment) {
    throw new AppError("La cita no existe", 404);
  }

  const { paidAmount, refundedAmount, pendingAmount, paymentStatus } =
    summarizeAppointmentPayments(appointment);

  return {
    appointment: {
      id: appointment.id,
      startDate: appointment.startDate,
      endDate: appointment.endDate,
      status: appointment.status,
      paymentStatus,
      storedPaymentStatus: appointment.paymentStatus,
      type: appointment.type,
      service: appointment.accountingService,
      agreedAmount: appointment.agreedAmount,
      patient: appointment.patient,
      psychologist: appointment.user,
    },
    paidAmount,
    pendingAmount,
    refundedAmount,
    allocations: appointment.incomeAllocations.map((allocation) => ({
      id: allocation.id,
      amount: allocation.amount,
      refundedAmount: allocation.refundedAmount,
      effectiveAmount: activeAllocationAmount(allocation),
      status: allocation.status,
      receipt: {
        ...allocation.income,
        receiptCode: `${allocation.income.series}-${allocation.income.receiptNumber
          .toString()
          .padStart(6, "0")}`,
      },
    })),
  };
};

const formatIncome = (income: IncomeDetails) => {
  const effectiveAmount = isEffectiveIncome(income.status)
    ? sumDecimals(
        income.allocations.map((allocation) =>
          allocation.status === AccountingIncomeAllocationStatus.REFUNDED
            ? zero()
            : Prisma.Decimal.max(
                zero(),
                allocation.amount.minus(allocation.refundedAmount)
              )
        )
      )
    : zero();

  return {
    ...income,
    receiptCode: `${income.series}-${income.receiptNumber
      .toString()
      .padStart(6, "0")}`,
    pdfUrl:
      income.pdfUrl ??
      `/api/v1/accounting/incomes/${income.id}/receipt.pdf`,
    effectiveAmount,
  };
};

const getIncomeDetailsTx = async (tx: TransactionClient, incomeId: string) => {
  const [income] = await getIncomeDetailsBatchTx(tx, [incomeId]);

  if (!income) {
    throw new AppError("El ingreso no existe", 404);
  }

  return formatIncome(income);
};

const reserveReceiptNumber = async (
  tx: TransactionClient,
  series: string
) => {
  try {
    const updated = await tx.accountingSequence.update({
      where: {
        documentType_series: {
          documentType: AccountingSequenceType.INCOME_RECEIPT,
          series,
        },
        isActive: true,
      },
      data: { nextNumber: { increment: 1 } },
      select: { nextNumber: true },
    });

    return updated.nextNumber - 1;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      throw new AppError(`No existe una secuencia activa para la serie ${series}`, 400);
    }
    throw error;
  }
};

const createIncomeTx = async (
  tx: TransactionClient,
  input: CreateIncomeInput,
  createdById: string,
  options: CreateIncomeTxOptions = {}
) => {
  const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
  if (paidAt.getTime() > Date.now() + 5 * 60 * 1000) {
    throw new AppError("La fecha del pago no puede estar en el futuro", 400);
  }

  await validateOperationInOpenPeriod(tx, paidAt);

  const appointmentIds = input.allocations.map(
    (allocation) => allocation.appointmentId
  );
  const { patient, appointments } = await getIncomeCreationContextTx(
    tx,
    input.patientId,
    appointmentIds,
    options.excludeIncomeId
  );

  if (!patient || !patient.isActive) {
    throw new AppError("El paciente no existe o está inactivo", 404);
  }

  if (appointments.length !== appointmentIds.length) {
    throw new AppError("Una o más citas no existen", 404);
  }

  const appointmentsById = new Map(
    appointments.map((appointment) => [appointment.id, appointment])
  );
  const agreedAmountAdjustments = new Map<
    string,
    { previousAmount: Prisma.Decimal; newAmount: Prisma.Decimal }
  >();

  for (const allocationInput of input.allocations) {
    const appointment = appointmentsById.get(allocationInput.appointmentId)!;

    if (appointment.patientId !== input.patientId) {
      throw new AppError(
        "Todas las citas del pago deben pertenecer al mismo paciente",
        400
      );
    }
    if (appointment.status === AppointmentStatus.CANCELED) {
      throw new AppError(
        `La cita ${appointment.id} está cancelada y no puede recibir pagos`,
        409
      );
    }
    if (!appointment.accountingService || !appointment.agreedAmount) {
      throw new AppError(
        `La cita ${appointment.id} no tiene servicio e importe configurados`,
        409
      );
    }

    const hasRefundPending = appointment.incomeAllocations.some(
      (allocation) =>
        allocation.status === AccountingIncomeAllocationStatus.REFUND_PENDING ||
        allocation.income.status ===
          AccountingIncomeStatus.CANCELLATION_REQUESTED ||
        allocation.income.status ===
          AccountingIncomeStatus.CORRECTION_REQUESTED
    );
    if (hasRefundPending) {
      throw new AppError(
        `La cita ${appointment.id} tiene una devolución o corrección pendiente`,
        409
      );
    }

    const paidAmount = sumDecimals(
      appointment.incomeAllocations.map(activeAllocationAmount)
    );
    const pendingAmount = Prisma.Decimal.max(
      zero(),
      appointment.agreedAmount.minus(paidAmount)
    );
    const allocationAmount = decimal(allocationInput.amount);

    if (allocationAmount.gt(pendingAmount)) {
      const canIncreaseAgreedAmount =
        options.allowAgreedAmountIncreaseForAppointmentIds?.has(
          appointment.id
        ) ?? false;

      if (!canIncreaseAgreedAmount) {
        if (pendingAmount.lte(0)) {
          throw new AppError(`La cita ${appointment.id} ya está pagada`, 409);
        }
        throw new AppError(
          `El abono para la cita ${appointment.id} supera el saldo pendiente de ${pendingAmount.toFixed(
            2
          )}`,
          400
        );
      }

      agreedAmountAdjustments.set(appointment.id, {
        previousAmount: appointment.agreedAmount,
        newAmount: paidAmount.plus(allocationAmount),
      });
    }
  }

  const totalAmount = decimal(input.totalAmount);
  const allocatedTotal = sumDecimals(
    input.allocations.map((allocation) => decimal(allocation.amount))
  );
  if (!allocatedTotal.equals(totalAmount)) {
    throw new AppError(
      "El total del pago debe coincidir con la suma de sus asignaciones",
      400
    );
  }

  await increaseAgreedAmountsTx(
    tx, agreedAmountAdjustments, createdById, options.excludeIncomeId
  );

  const series = DEFAULT_INCOME_SERIES;
  const receiptNumber = await reserveReceiptNumber(tx, series);
  const subtotal = totalAmount
    .div(decimal(1.18))
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const taxAmount = totalAmount.minus(subtotal);

  const incomeId = randomUUID();
  const income = await tx.accountingIncome.create({
    data: {
      id: incomeId,
      pdfUrl: `/api/v1/accounting/incomes/${incomeId}/receipt.pdf`,
      series,
      receiptNumber,
      paidAt,
      clientName: input.clientName.trim(),
      clientDocument: input.clientDocument.trim(),
      clientPhone: input.clientPhone.trim(),
      patientId: patient.id,
      patientNameSnapshot: `${patient.firstName} ${patient.lastName}`,
      patientDocumentSnapshot: patient.dni,
      clinicalHistoryNumberSnapshot: patient.clinicalHistory.displayInt,
      paymentMethod: input.paymentMethod,
      subtotal,
      taxRate: decimal(18),
      taxAmount,
      totalAmount,
      createdById,
    },
    select: { id: true },
  });

  await tx.accountingIncomeAllocation.createMany({
    data: input.allocations.map((allocationInput) => {
      const appointment = appointmentsById.get(allocationInput.appointmentId)!;
      return {
        incomeId: income.id,
        appointmentId: appointment.id,
        amount: decimal(allocationInput.amount),
        serviceNameSnapshot: appointment.accountingService!.name,
        psychologistNameSnapshot: `${appointment.user.firstName} ${appointment.user.lastName}`,
        appointmentTypeSnapshot: appointment.type,
      };
    }),
  });

  await tx.accountingAuditLog.create({
    data: {
      entityType: "AccountingIncome",
      entityId: income.id,
      action: "CREATED",
      performedById: createdById,
      newData: {
        series,
        receiptNumber,
        patientId: patient.id,
        totalAmount: totalAmount.toFixed(2),
        allocations: input.allocations,
      },
    },
  });

  // The caller synchronizes all affected appointments and loads the response once.
  return income;
};

export const createAccountingServiceService = async (
  input: CreateAccountingServiceInput
) => {
  const code = input.code.trim().toUpperCase();
  const existing = await prisma.accountingService.findUnique({
    where: { code },
    select: { id: true },
  });
  if (existing) {
    throw new AppError(`Ya existe un servicio con el código ${code}`, 409);
  }

  return prisma.accountingService.create({
    data: {
      code,
      name: input.name.trim(),
      description: input.description?.trim(),
      defaultPrice:
        input.defaultPrice !== undefined
          ? decimal(input.defaultPrice)
          : undefined,
    },
  });
};

export const listAccountingServicesService = async (
  includeInactive = false
) =>
  prisma.accountingService.findMany({
    where: includeInactive ? undefined : { isActive: true },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: { id: true, name: true },
  });

export const configureAppointmentBillingService = async (
  input: ConfigureAppointmentBillingInput,
  performedById: string
) =>
  runSerializable(async (tx) => {
    const [appointment, service] = await Promise.all([
      tx.appointment.findUnique({
        where: { id: input.params.id },
        include: {
          incomeAllocations: {
            include: {
              income: {
                select: {
                  status: true,
                  monthlyClose: { select: { status: true } },
                },
              },
            },
          },
        },
      }),
      tx.accountingService.findUnique({
        where: { id: input.body.serviceId },
      }),
    ]);

    if (!appointment) {
      throw new AppError("La cita no existe", 404);
    }
    if (!service || !service.isActive) {
      throw new AppError("El servicio contable no existe o está inactivo", 404);
    }
    if (appointment.status === AppointmentStatus.CANCELED) {
      throw new AppError("No se puede configurar una cita cancelada", 409);
    }
    if (
      appointment.incomeAllocations.some(
        (allocation) =>
          allocation.income.monthlyClose && allocation.income.monthlyClose.status !== AccountingMonthlyCloseStatus.OPEN
      )
    ) {
      throw new AppError(
        "La cita tiene pagos incluidos en un cierre contable y no puede modificarse",
        409
      );
    }

    const paidAmount = sumDecimals(
      appointment.incomeAllocations.map(activeAllocationAmount)
    );
    const agreedAmount = decimal(input.body.agreedAmount);
    if (agreedAmount.lt(paidAmount)) {
      throw new AppError(
        `El importe acordado no puede ser menor que el total pagado de ${paidAmount.toFixed(
          2
        )}`,
        400
      );
    }

    const paymentStatus = resolvePaymentStatus({
      agreedAmount,
      paidAmount,
      refundPending: appointment.incomeAllocations.some(
        (allocation) =>
          allocation.status === AccountingIncomeAllocationStatus.REFUND_PENDING
      ),
      hasRefundHistory: appointment.incomeAllocations.some((allocation) =>
        allocation.refundedAmount.gt(0)
      ),
    });

    await tx.appointment.update({
      where: { id: appointment.id },
      data: {
        accountingServiceId: service.id,
        agreedAmount,
        paymentStatus,
      },
    });

    await tx.accountingAuditLog.create({
      data: {
        entityType: "Appointment",
        entityId: appointment.id,
        action: "BILLING_CONFIGURED",
        performedById,
        previousData: {
          accountingServiceId: appointment.accountingServiceId,
          agreedAmount: appointment.agreedAmount?.toFixed(2) ?? null,
        },
        newData: {
          accountingServiceId: service.id,
          agreedAmount: agreedAmount.toFixed(2),
          paymentStatus,
        },
      },
    });

    return getAppointmentPaymentSummaryTx(tx, appointment.id);
  });

export const createIncomeService = async (
  input: CreateIncomeInput,
  createdById: string
) => runSerializable(async (tx) => {
  const income = await createIncomeTx(tx, input, createdById);
  await syncAppointmentPaymentStatuses(
    tx,
    input.allocations.map(({ appointmentId }) => appointmentId)
  );
  return getIncomeDetailsTx(tx, income.id);
});

export const getAccountingBalanceService = async (
  input: AccountingBalanceInput
) => {
  const calculatedAt = new Date();
  const from = input.from ? new Date(input.from) : undefined;
  const to = input.to ? new Date(input.to) : calculatedAt;

  if (from && from >= to) {
    throw new AppError("'to' must be greater than 'from'", 400);
  }

  const dateFilter = {
    ...(from ? { gte: from } : {}),
    lt: to,
  };

  const [incomeTotals, expenseTotals] = await prisma.$transaction(
    [
      prisma.accountingIncomeAllocation.aggregate({
        where: {
          status: { not: AccountingIncomeAllocationStatus.REFUNDED },
          income: {
            status: { in: EFFECTIVE_INCOME_STATUSES },
            paidAt: dateFilter,
          },
        },
        _sum: { amount: true, refundedAmount: true },
      }),
      prisma.accountingExpense.aggregate({
        where: {
          status: AccountingExpenseStatus.APPROVED,
          expenseDate: dateFilter,
        },
        _sum: { amount: true },
      }),
    ],
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    }
  );

  const allocatedIncome = incomeTotals._sum.amount ?? zero();
  const refundedIncome = incomeTotals._sum.refundedAmount ?? zero();
  const effectiveIncome = allocatedIncome.minus(refundedIncome);
  const approvedExpenses = expenseTotals._sum.amount ?? zero();

  return {
    currency: "PEN",
    timeZone: "America/Lima",
    period: {
      from: from ?? null,
      to,
    },
    totals: {
      effectiveIncome,
      approvedExpenses,
      availableBalance: effectiveIncome.minus(approvedExpenses),
    },
    calculatedAt,
  };
};

export const listIncomesService = async (input: ListIncomesInput) => {
  const page = Number(input.page ?? 1);
  const take = Number(input.take ?? 20);
  const where: Prisma.AccountingIncomeWhereInput = {
    ...(input.from || input.to
      ? {
          paidAt: {
            ...(input.from ? { gte: new Date(input.from) } : {}),
            ...(input.to ? { lt: new Date(input.to) } : {}),
          },
        }
      : {}),
    ...(input.patientId ? { patientId: input.patientId } : {}),
    ...(input.psychologistId
      ? {
          allocations: {
            some: { appointment: { userId: input.psychologistId } },
          },
        }
      : {}),
    ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.series ? { series: input.series.toUpperCase() } : {}),
    ...(input.receiptNumber ? { receiptNumber: input.receiptNumber } : {}),
    ...(input.search
      ? {
          OR: [
            { clientName: { contains: input.search, mode: "insensitive" } },
            {
              patientNameSnapshot: {
                contains: input.search,
                mode: "insensitive",
              },
            },
            { clientDocument: { contains: input.search } },
            { patientDocumentSnapshot: { contains: input.search } },
          ],
        }
      : {}),
  };

  const [rawItems, total] = await prisma.$transaction([
    prisma.accountingIncome.findMany({
      where,
      select: {
        id: true,
        series: true,
        receiptNumber: true,
        paidAt: true,
        clientName: true,
        clientDocument: true,
        clientPhone: true,
        patientNameSnapshot: true,
        patientDocumentSnapshot: true,
        paymentMethod: true,
        subtotal: true,
        taxAmount: true,
        totalAmount: true,
        status: true,
        createdAt: true,
        createdBy: { select: { firstName: true, lastName: true } },
        allocations: {
          orderBy: { createdAt: "asc" },
          take: 1,
          select: {
            appointmentTypeSnapshot: true,
            serviceNameSnapshot: true,
            psychologistNameSnapshot: true,
          },
        },
      },
      orderBy: [{ paidAt: "desc" }, { receiptNumber: "desc" }],
      skip: (page - 1) * take,
      take,
    }),
    prisma.accountingIncome.count({ where }),
  ]);

  const incomeIds = rawItems.map((item) => item.id);
  const allocations = incomeIds.length
    ? await prisma.accountingIncomeAllocation.findMany({
        where: { incomeId: { in: incomeIds } },
        select: {
          incomeId: true,
          amount: true,
          refundedAmount: true,
          status: true,
        },
      })
    : [];

  const allocationsByIncomeId = new Map<string, typeof allocations>();
  for (const alloc of allocations) {
    if (!allocationsByIncomeId.has(alloc.incomeId)) {
      allocationsByIncomeId.set(alloc.incomeId, []);
    }
    allocationsByIncomeId.get(alloc.incomeId)!.push(alloc);
  }

  const items = rawItems.map((item) => {
    const itemAllocations = allocationsByIncomeId.get(item.id) || [];
    const effectiveAmount = isEffectiveIncome(item.status)
      ? sumDecimals(
          itemAllocations.map((allocation) =>
            allocation.status === AccountingIncomeAllocationStatus.REFUNDED
              ? zero()
              : Prisma.Decimal.max(
                  zero(),
                  allocation.amount.minus(allocation.refundedAmount)
                )
          )
        )
      : zero();

    return {
      ...item,
      effectiveAmount,
    };
  });

  return {
    page,
    take,
    total,
    totalPages: Math.ceil(total / take),
    items,
  };
};

export const getIncomeByIdService = async (incomeId: string) =>
  getIncomeDetailsTx(prisma, incomeId);

const limaDate = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

export const getDailyIncomeRegisterService = async (
  input: DailyIncomeRegisterInput
) => {
  const date = input.date ?? limaDate(new Date());
  const from = new Date(`${date}T00:00:00-05:00`);
  const to = new Date(from.getTime() + 24 * 60 * 60 * 1000);

  const incomes = await prisma.accountingIncome.findMany({
    where: {
      paidAt: { gte: from, lt: to },
      status: { in: EFFECTIVE_INCOME_STATUSES },
    },
    include: incomeDetailsInclude,
    orderBy: [{ paidAt: "asc" }, { receiptNumber: "asc" }],
  });

  const entries = incomes.map((income) => {
    const formatted = formatIncome(income);
    const psychologists = Array.from(
      new Map(
        income.allocations.map(({ appointment }) => [
          appointment.user.id,
          {
            id: appointment.user.id,
            name: `${appointment.user.firstName} ${appointment.user.lastName}`,
          },
        ])
      ).values()
    );

    return {
      id: income.id,
      receiptCode: formatted.receiptCode,
      paidAt: income.paidAt,
      clinicalHistoryNumber: income.clinicalHistoryNumberSnapshot,
      patientDocument: income.patientDocumentSnapshot,
      patientName: income.patientNameSnapshot,
      clientName: income.clientName,
      paymentMethod: income.paymentMethod,
      grossAmount: income.totalAmount,
      netPaidAmount: formatted.effectiveAmount,
      subtotal: income.subtotal,
      taxAmount: income.taxAmount,
      status: income.status,
      psychologists,
    };
  });

  return {
    date,
    timeZone: "America/Lima",
    from,
    to,
    count: entries.length,
    grossTotal: sumDecimals(incomes.map((income) => income.totalAmount)),
    netPaidTotal: sumDecimals(entries.map((entry) => entry.netPaidAmount)),
    subtotalTotal: sumDecimals(incomes.map((income) => income.subtotal)),
    taxTotal: sumDecimals(incomes.map((income) => income.taxAmount)),
    entries,
  };
};

export const generateIncomeReceiptPdfService = async (incomeId: string) => {
  const income = await getIncomeDetailsTx(prisma, incomeId);
  const buffer = await buildIncomeReceiptPdf(income);

  return {
    buffer,
    filename: `${income.receiptCode}.pdf`,
  };
};

export const getAppointmentPaymentSummaryService = async (
  appointmentId: string
) => getAppointmentPaymentSummaryTx(prisma, appointmentId);

export const listIncomeChangeRequestsService = async (
  input: ListIncomeChangeRequestsInput
) => {
  const page = Number(input.page ?? 1);
  const take = Number(input.take ?? 20);
  const where: Prisma.ReceiptChangeRequestWhereInput = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.type ? { type: input.type } : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.receiptChangeRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * take,
      take,
      include: {
        income: {
          select: {
            id: true,
            series: true,
            receiptNumber: true,
            totalAmount: true,
            status: true,
            patientNameSnapshot: true,
          },
        },
        allocation: {
          include: {
            appointment: {
              select: { id: true, startDate: true, paymentStatus: true },
            },
          },
        },
        requestedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
        reviewedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    }),
    prisma.receiptChangeRequest.count({ where }),
  ]);

  return {
    page,
    take,
    total,
    totalPages: Math.ceil(total / take),
    items: items.map((item) => ({
      ...item,
      receiptCode: `${item.income.series}-${item.income.receiptNumber
        .toString()
        .padStart(6, "0")}`,
    })),
  };
};

export const createIncomeChangeRequestService = async (
  input: CreateIncomeChangeRequestInput,
  requestedById: string
) =>
  runSerializable(async (tx) => {
    const income = await tx.accountingIncome.findUnique({
      where: { id: input.params.id },
      include: {
        allocations: true,
        changeRequests: {
          where: { status: ReceiptChangeStatus.PENDING },
          select: { id: true },
        },
        monthlyClose: { select: { status: true } },
      },
    });

    if (!income) {
      throw new AppError("El ingreso no existe", 404);
    }
    if (income.monthlyClose && income.monthlyClose.status !== AccountingMonthlyCloseStatus.OPEN) {
      throw new AppError(
        "No se puede modificar un ingreso incluido en un cierre contable",
        409
      );
    }
    if (income.changeRequests.length > 0) {
      throw new AppError("El ingreso ya tiene una solicitud pendiente", 409);
    }
    if (
      !([
        AccountingIncomeStatus.ISSUED,
        AccountingIncomeStatus.PARTIALLY_REFUNDED,
      ] as AccountingIncomeStatus[]).includes(income.status)
    ) {
      throw new AppError(
        `El ingreso en estado ${income.status} no admite nuevas solicitudes`,
        409
      );
    }
    if (
      input.body.type === ReceiptChangeType.CORRECTION &&
      income.allocations.some((allocation) => allocation.refundedAmount.gt(0))
    ) {
      throw new AppError(
        "No se puede corregir un ingreso con devoluciones previas, porque el reemplazo no conserva su historial de devoluciones",
        409
      );
    }

    let targetAllocation:
      | (typeof income.allocations)[number]
      | undefined;
    if (input.body.type === ReceiptChangeType.REFUND) {
      targetAllocation = income.allocations.find(
        (allocation) => allocation.id === input.body.allocationId
      );
      if (!targetAllocation) {
        throw new AppError(
          "La asignación no pertenece al ingreso indicado",
          400
        );
      }
      if (targetAllocation.status === AccountingIncomeAllocationStatus.REFUNDED) {
        throw new AppError("La asignación ya fue devuelta completamente", 409);
      }
      const refundableAmount = targetAllocation.amount.minus(
        targetAllocation.refundedAmount
      );
      if (decimal(input.body.requestedAmount!).gt(refundableAmount)) {
        throw new AppError(
          `La devolución supera el monto disponible de ${refundableAmount.toFixed(
            2
          )}`,
          400
        );
      }
    }

    const request = await tx.receiptChangeRequest.create({
      data: {
        type: input.body.type,
        reason: input.body.reason.trim(),
        requestedAmount:
          input.body.requestedAmount !== undefined
            ? decimal(input.body.requestedAmount)
            : undefined,
        incomeId: income.id,
        allocationId: targetAllocation?.id,
        requestedById,
      },
    });

    if (input.body.type === ReceiptChangeType.CANCELLATION) {
      await tx.accountingIncome.update({
        where: { id: income.id },
        data: { status: AccountingIncomeStatus.CANCELLATION_REQUESTED },
      });
    } else if (input.body.type === ReceiptChangeType.CORRECTION) {
      await tx.accountingIncome.update({
        where: { id: income.id },
        data: { status: AccountingIncomeStatus.CORRECTION_REQUESTED },
      });
    }

    const affectedAllocations = targetAllocation
      ? [targetAllocation]
      : income.allocations.filter(
          (allocation) =>
            allocation.status !== AccountingIncomeAllocationStatus.REFUNDED
        );

    if (affectedAllocations.length > 0) {
      await tx.accountingIncomeAllocation.updateMany({
        where: { id: { in: affectedAllocations.map(({ id }) => id) } },
        data: { status: AccountingIncomeAllocationStatus.REFUND_PENDING },
      });
      await tx.appointment.updateMany({
        where: {
          id: {
            in: affectedAllocations.map(({ appointmentId }) => appointmentId),
          },
        },
        data: { paymentStatus: AppointmentPaymentStatus.REFUND_PENDING },
      });
    }

    await tx.accountingAuditLog.create({
      data: {
        entityType: "ReceiptChangeRequest",
        entityId: request.id,
        action: "CREATED",
        reason: request.reason,
        performedById: requestedById,
        newData: {
          incomeId: income.id,
          type: request.type,
          allocationId: request.allocationId,
          requestedAmount: request.requestedAmount?.toFixed(2) ?? null,
        },
      },
    });

    return request;
  });

const restoreIncomeStatusAfterRejectedRequest = (
  allocations: Array<{
    refundedAmount: Prisma.Decimal;
    status: AccountingIncomeAllocationStatus;
  }>
) =>
  allocations.some(
    (allocation) =>
      allocation.refundedAmount.gt(0) ||
      allocation.status === AccountingIncomeAllocationStatus.REFUNDED
  )
    ? AccountingIncomeStatus.PARTIALLY_REFUNDED
    : AccountingIncomeStatus.ISSUED;

export const reviewIncomeChangeRequestService = async (
  input: ReviewIncomeChangeRequestInput,
  reviewedById: string
) =>
  runSerializable(async (tx) => {
      const request = await tx.receiptChangeRequest.findUnique({
        where: { id: input.params.id },
        include: {
          income: {
            include: {
              allocations: true,
              monthlyClose: { select: { status: true } },
            },
          },
          allocation: true,
        },
      });

      if (!request) {
        throw new AppError("La solicitud no existe", 404);
      }
      if (request.status !== ReceiptChangeStatus.PENDING) {
        throw new AppError("La solicitud ya fue revisada", 409);
      }
      if (
        request.income.monthlyClose && request.income.monthlyClose.status !== AccountingMonthlyCloseStatus.OPEN
      ) {
        throw new AppError(
          "No se puede revisar un ingreso incluido en un cierre contable",
          409
        );
      }
      if (
        request.type !== ReceiptChangeType.CORRECTION &&
        input.body.replacement
      ) {
        throw new AppError(
          "Solo una corrección puede crear un comprobante reemplazante",
          400
        );
      }
      if (
        input.body.status === ReceiptChangeStatus.APPROVED &&
        request.type === ReceiptChangeType.CORRECTION &&
        request.income.allocations.some((allocation) =>
          allocation.refundedAmount.gt(0)
        )
      ) {
        throw new AppError(
          "No se puede aprobar una corrección de un ingreso con devoluciones previas. Rechace la solicitud para desbloquear el comprobante",
          409
        );
      }

      const affectedAppointmentIds = new Set<string>();
      let replacementIncomeId: string | undefined;

      if (input.body.status === ReceiptChangeStatus.REJECTED) {
        if (request.type === ReceiptChangeType.REFUND && request.allocation) {
          await tx.accountingIncomeAllocation.update({
            where: { id: request.allocation.id },
            data: {
              status: request.allocation.refundedAmount.gte(
                request.allocation.amount
              )
                ? AccountingIncomeAllocationStatus.REFUNDED
                : AccountingIncomeAllocationStatus.ACTIVE,
            },
          });
          affectedAppointmentIds.add(request.allocation.appointmentId);
        } else {
          await tx.accountingIncomeAllocation.updateMany({
            where: {
              incomeId: request.income.id,
              status: AccountingIncomeAllocationStatus.REFUND_PENDING,
            },
            data: { status: AccountingIncomeAllocationStatus.ACTIVE },
          });
          request.income.allocations.forEach((allocation) =>
            affectedAppointmentIds.add(allocation.appointmentId)
          );
        }

        await tx.accountingIncome.update({
          where: { id: request.income.id },
          data: {
            status: restoreIncomeStatusAfterRejectedRequest(
              request.income.allocations
            ),
          },
        });
      } else if (request.type === ReceiptChangeType.CANCELLATION) {
        await refundIncomeAllocationsTx(tx, request.income.id);
        for (const allocation of request.income.allocations) {
          affectedAppointmentIds.add(allocation.appointmentId);
        }
        await tx.accountingIncome.update({
          where: { id: request.income.id },
          data: { status: AccountingIncomeStatus.CANCELED },
        });
      } else if (request.type === ReceiptChangeType.REFUND) {
        if (!request.allocation || !request.requestedAmount) {
          throw new AppError("La solicitud de devolución está incompleta", 409);
        }
        const refundedAmount = request.allocation.refundedAmount.plus(
          request.requestedAmount
        );
        await tx.accountingIncomeAllocation.update({
          where: { id: request.allocation.id },
          data: {
            refundedAmount,
            status: refundedAmount.gte(request.allocation.amount)
              ? AccountingIncomeAllocationStatus.REFUNDED
              : AccountingIncomeAllocationStatus.ACTIVE,
          },
        });
        affectedAppointmentIds.add(request.allocation.appointmentId);

        const fullyRefunded = request.income.allocations.every((allocation) =>
          (allocation.id === request.allocation!.id
            ? refundedAmount
            : allocation.refundedAmount).gte(allocation.amount)
        );
        await tx.accountingIncome.update({
          where: { id: request.income.id },
          data: {
            status: fullyRefunded
              ? AccountingIncomeStatus.REFUNDED
              : AccountingIncomeStatus.PARTIALLY_REFUNDED,
          },
        });
      } else {
        if (!input.body.replacement) {
          throw new AppError(
            "Aprobar una corrección requiere los datos del comprobante reemplazante",
            400
          );
        }
        if (
          request.requestedAmount &&
          !request.requestedAmount.equals(
            decimal(input.body.replacement.totalAmount)
          )
        ) {
          throw new AppError(
            `El comprobante reemplazante debe tener el monto solicitado de ${request.requestedAmount.toFixed(
              2
            )}`,
            400
          );
        }

        await refundIncomeAllocationsTx(tx, request.income.id);
        for (const allocation of request.income.allocations) {
          affectedAppointmentIds.add(allocation.appointmentId);
        }
        await tx.accountingIncome.update({
          where: { id: request.income.id },
          data: { status: AccountingIncomeStatus.CORRECTED },
        });

        const replacement = await createIncomeTx(
          tx,
          {
            ...input.body.replacement,
            patientId: request.income.patientId,
            paidAt:
              input.body.replacement.paidAt ?? request.income.paidAt.toISOString(),
            clientName:
              input.body.replacement.clientName ?? request.income.clientName,
            clientDocument:
              input.body.replacement.clientDocument ??
              request.income.clientDocument,
            clientPhone:
              input.body.replacement.clientPhone ?? request.income.clientPhone,
          },
          reviewedById,
          {
            excludeIncomeId: request.income.id,
            allowAgreedAmountIncreaseForAppointmentIds: new Set(
              request.income.allocations.map(
                (allocation) => allocation.appointmentId
              )
            ),
          }
        );
        replacementIncomeId = replacement.id;
        input.body.replacement.allocations.forEach((allocation) =>
          affectedAppointmentIds.add(allocation.appointmentId)
        );
      }

      const reviewedRequest = await tx.receiptChangeRequest.update({
        where: { id: request.id },
        data: {
          status: input.body.status,
          reviewComment: input.body.reviewComment?.trim(),
          reviewedById,
          reviewedAt: new Date(),
          replacementIncomeId,
        },
      });

      await syncAppointmentPaymentStatuses(tx, affectedAppointmentIds);

      await tx.accountingAuditLog.create({
        data: {
          entityType: "ReceiptChangeRequest",
          entityId: request.id,
          action:
            input.body.status === ReceiptChangeStatus.APPROVED
              ? "APPROVED"
              : "REJECTED",
          reason: input.body.reviewComment?.trim(),
          performedById: reviewedById,
          newData: {
            incomeId: request.income.id,
            type: request.type,
            replacementIncomeId: replacementIncomeId ?? null,
          },
        },
      });

      // Batch relation reads for both receipts, retaining the atomic response snapshot.
      const incomeIds = replacementIncomeId
        ? [request.income.id, replacementIncomeId]
        : [request.income.id];
      const incomes = await getIncomeDetailsBatchTx(tx, incomeIds);
      const incomesById = new Map(incomes.map((income) => [income.id, income]));
      const income = incomesById.get(request.income.id);
      const replacementIncome = replacementIncomeId
        ? incomesById.get(replacementIncomeId)
        : null;
      if (!income || (replacementIncomeId && !replacementIncome)) {
        throw new AppError("El ingreso no existe", 404);
      }

      return {
        request: reviewedRequest,
        income: formatIncome(income),
        replacementIncome: replacementIncome ? formatIncome(replacementIncome) : null,
      };
  });

