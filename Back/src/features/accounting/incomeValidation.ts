import {
  Prisma,
  type AccountingIncomeAllocationStatus,
  type AccountingIncomeStatus,
  type AppointmentStatus,
  type AppointmentType,
} from "@prisma/client";

type IncomeCreationPatient = {
  id: string;
  isActive: boolean;
  firstName: string;
  lastName: string;
  dni: string;
  clinicalHistory: { displayInt: number };
};

type IncomeCreationAppointment = {
  id: string;
  patientId: string;
  status: AppointmentStatus;
  type: AppointmentType;
  agreedAmount: Prisma.Decimal | null;
  accountingService: { name: string } | null;
  user: { id: string; firstName: string; lastName: string };
  incomeAllocations: Array<{
    amount: Prisma.Decimal;
    refundedAmount: Prisma.Decimal;
    status: AccountingIncomeAllocationStatus;
    income: { status: AccountingIncomeStatus };
  }>;
};

type PatientRow = Omit<IncomeCreationPatient, "clinicalHistory"> & {
  clinicalHistoryDisplayInt: number;
};

type AppointmentRow = {
  id: string;
  patientId: string;
  status: AppointmentStatus;
  type: AppointmentType;
  agreedAmount: Prisma.Decimal | null;
  accountingServiceName: string | null;
  userId: string;
  userFirstName: string;
  userLastName: string;
} & (
  | {
      allocationId: null;
      allocationAmount: null;
      allocationRefundedAmount: null;
      allocationStatus: null;
      incomeStatus: null;
    }
  | {
      allocationId: string;
      allocationAmount: Prisma.Decimal;
      allocationRefundedAmount: Prisma.Decimal;
      allocationStatus: AccountingIncomeAllocationStatus;
      incomeStatus: AccountingIncomeStatus;
    }
);

export const getIncomeCreationContextTx = async (
  tx: Prisma.TransactionClient,
  patientId: string,
  appointmentIds: readonly string[],
  excludeIncomeId?: string
): Promise<{
  patient: IncomeCreationPatient | undefined;
  appointments: IncomeCreationAppointment[];
}> => {
  const [patientRow] = await tx.$queryRaw<PatientRow[]>`
    SELECT patient."id", patient."isActive", patient."firstName",
           patient."lastName", patient."dni",
           history."displayInt" AS "clinicalHistoryDisplayInt"
    FROM "Patient" AS patient
    JOIN "ClinicalHistory" AS history
      ON history."id" = patient."clinicalHistoryId"
    WHERE patient."id" = ${patientId}
  `;

  const patient = patientRow
    ? {
        id: patientRow.id,
        isActive: patientRow.isActive,
        firstName: patientRow.firstName,
        lastName: patientRow.lastName,
        dni: patientRow.dni,
        clinicalHistory: { displayInt: patientRow.clinicalHistoryDisplayInt },
      }
    : undefined;

  if (appointmentIds.length === 0) {
    return { patient, appointments: [] };
  }

  // Keep excluded allocations in the join predicate so appointments with no
  // remaining allocations are still returned. Raw numeric columns stay Decimal.
  const allocationExclusion = excludeIncomeId
    ? Prisma.sql`AND allocation."incomeId" <> ${excludeIncomeId}`
    : Prisma.empty;
  const rows = await tx.$queryRaw<AppointmentRow[]>(Prisma.sql`
    SELECT appointment."id", appointment."patientId",
           appointment."status"::text AS "status",
           appointment."type"::text AS "type", appointment."agreedAmount",
           service."name" AS "accountingServiceName",
           psychologist."id" AS "userId",
           psychologist."firstName" AS "userFirstName",
           psychologist."lastName" AS "userLastName",
           allocation."id" AS "allocationId",
           allocation."amount" AS "allocationAmount",
           allocation."refundedAmount" AS "allocationRefundedAmount",
           allocation."status"::text AS "allocationStatus",
           income."status"::text AS "incomeStatus"
    FROM "Appointment" AS appointment
    JOIN "User" AS psychologist ON psychologist."id" = appointment."userId"
    LEFT JOIN "AccountingService" AS service
      ON service."id" = appointment."accountingServiceId"
    LEFT JOIN "AccountingIncomeAllocation" AS allocation
      ON allocation."appointmentId" = appointment."id" ${allocationExclusion}
    LEFT JOIN "AccountingIncome" AS income ON income."id" = allocation."incomeId"
    WHERE appointment."id" IN (${Prisma.join(appointmentIds)})
  `);

  const appointmentsById = new Map<string, IncomeCreationAppointment>();
  for (const row of rows) {
    let appointment = appointmentsById.get(row.id);
    if (!appointment) {
      appointment = {
        id: row.id,
        patientId: row.patientId,
        status: row.status,
        type: row.type,
        agreedAmount: row.agreedAmount,
        accountingService:
          row.accountingServiceName === null
            ? null
            : { name: row.accountingServiceName },
        user: {
          id: row.userId,
          firstName: row.userFirstName,
          lastName: row.userLastName,
        },
        incomeAllocations: [],
      };
      appointmentsById.set(row.id, appointment);
    }

    if (row.allocationId !== null) {
      appointment.incomeAllocations.push({
        amount: row.allocationAmount,
        refundedAmount: row.allocationRefundedAmount,
        status: row.allocationStatus,
        income: { status: row.incomeStatus },
      });
    }
  }

  return { patient, appointments: Array.from(appointmentsById.values()) };
};
