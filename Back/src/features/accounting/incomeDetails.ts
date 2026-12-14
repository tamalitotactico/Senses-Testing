import { Prisma } from "@prisma/client";
import type {
  AccountingIncome,
  AccountingIncomeAllocation,
  ReceiptChangeRequest,
} from "@prisma/client";
import type { IncomeDetails } from "./service";

type IncomeRow = AccountingIncome & {
  patientRelationId: string;
  patientFirstName: string;
  patientLastName: string;
  patientDni: string;
  createdByRelationId: string;
  createdByFirstName: string;
  createdByLastName: string;
};

type AllocationDetails = IncomeDetails["allocations"][number];
type AppointmentDetails = AllocationDetails["appointment"];
type AllocationRow = AccountingIncomeAllocation & {
  appointmentRelationId: string;
  appointmentStartDate: Date;
  appointmentEndDate: Date;
  appointmentStatus: AppointmentDetails["status"];
  appointmentPaymentStatus: AppointmentDetails["paymentStatus"];
  appointmentAgreedAmount: AppointmentDetails["agreedAmount"];
  appointmentPatientId: string;
  accountingServiceRelationId: string | null;
  accountingServiceCode: string | null;
  accountingServiceName: string | null;
  userRelationId: string;
  userFirstName: string;
  userLastName: string;
  officeName: string;
  locationName: string;
  locationAddress: string;
};

type ChangeRequestDetails = IncomeDetails["changeRequests"][number];
type ChangeRequestRow = ReceiptChangeRequest & {
  requestedByRelationId: string;
  requestedByFirstName: string;
  requestedByLastName: string;
  reviewedByRelationId: string | null;
  reviewedByFirstName: string | null;
  reviewedByLastName: string | null;
};

/**
 * Load the existing income detail contract with three scoped SQL reads.
 * Numeric and timestamp columns stay native Prisma.Decimal and Date values;
 * only enum columns are cast to text. Keep projections aligned with
 * incomeDetailsInclude and the corresponding Prisma scalar models.
 */
export const getIncomeDetailsBatchTx = async (
  tx: Prisma.TransactionClient,
  requestedIds: readonly string[]
): Promise<IncomeDetails[]> => {
  const ids = [...new Set(requestedIds)];
  if (ids.length === 0) return [];

  const incomeRows = await tx.$queryRaw<IncomeRow[]>(Prisma.sql`
    SELECT
      i."id", i."series", i."receiptNumber", i."paidAt",
      i."clientName", i."clientDocument", i."clientPhone", i."patientId",
      i."patientNameSnapshot", i."patientDocumentSnapshot",
      i."clinicalHistoryNumberSnapshot",
      i."paymentMethod"::text AS "paymentMethod",
      i."subtotal", i."taxRate", i."taxAmount", i."totalAmount", i."pdfUrl",
      i."status"::text AS "status", i."createdById", i."monthlyCloseId",
      i."createdAt", i."updatedAt",
      p."id" AS "patientRelationId", p."firstName" AS "patientFirstName",
      p."lastName" AS "patientLastName", p."dni" AS "patientDni",
      creator."id" AS "createdByRelationId",
      creator."firstName" AS "createdByFirstName",
      creator."lastName" AS "createdByLastName"
    FROM "AccountingIncome" i
    INNER JOIN "Patient" p ON p."id" = i."patientId"
    INNER JOIN "User" creator ON creator."id" = i."createdById"
    WHERE i."id" IN (${Prisma.join(ids)})
  `);
  if (incomeRows.length === 0) return [];

  const foundIds = incomeRows.map(({ id }) => id);
  const allocationRows = await tx.$queryRaw<AllocationRow[]>(Prisma.sql`
    SELECT
      a."id", a."amount", a."serviceNameSnapshot",
      a."psychologistNameSnapshot",
      a."appointmentTypeSnapshot"::text AS "appointmentTypeSnapshot",
      a."status"::text AS "status", a."refundedAmount", a."incomeId",
      a."appointmentId", a."createdAt", a."updatedAt",
      appointment."id" AS "appointmentRelationId",
      appointment."startDate" AS "appointmentStartDate",
      appointment."endDate" AS "appointmentEndDate",
      appointment."status"::text AS "appointmentStatus",
      appointment."paymentStatus"::text AS "appointmentPaymentStatus",
      appointment."agreedAmount" AS "appointmentAgreedAmount",
      appointment."patientId" AS "appointmentPatientId",
      service."id" AS "accountingServiceRelationId",
      service."code" AS "accountingServiceCode",
      service."name" AS "accountingServiceName",
      provider."id" AS "userRelationId",
      provider."firstName" AS "userFirstName",
      provider."lastName" AS "userLastName",
      office."name" AS "officeName", location."name" AS "locationName",
      location."address" AS "locationAddress"
    FROM "AccountingIncomeAllocation" a
    INNER JOIN "Appointment" appointment ON appointment."id" = a."appointmentId"
    LEFT JOIN "AccountingService" service ON service."id" = appointment."accountingServiceId"
    INNER JOIN "User" provider ON provider."id" = appointment."userId"
    INNER JOIN "Office" office ON office."id" = appointment."officeId"
    INNER JOIN "Location" location ON location."id" = office."locationId"
    WHERE a."incomeId" IN (${Prisma.join(foundIds)})
    ORDER BY a."createdAt" ASC
  `);

  const changeRequestRows = await tx.$queryRaw<ChangeRequestRow[]>(Prisma.sql`
    SELECT
      r."id", r."type"::text AS "type", r."reason", r."requestedAmount",
      r."status"::text AS "status", r."incomeId", r."allocationId",
      r."requestedById", r."reviewedById", r."reviewedAt", r."reviewComment",
      r."replacementIncomeId", r."createdAt", r."updatedAt",
      requester."id" AS "requestedByRelationId",
      requester."firstName" AS "requestedByFirstName",
      requester."lastName" AS "requestedByLastName",
      reviewer."id" AS "reviewedByRelationId",
      reviewer."firstName" AS "reviewedByFirstName",
      reviewer."lastName" AS "reviewedByLastName"
    FROM "ReceiptChangeRequest" r
    INNER JOIN "User" requester ON requester."id" = r."requestedById"
    LEFT JOIN "User" reviewer ON reviewer."id" = r."reviewedById"
    WHERE r."incomeId" IN (${Prisma.join(foundIds)})
    ORDER BY r."createdAt" DESC
  `);

  const allocationsByIncome = new Map<string, AllocationDetails[]>();
  for (const row of allocationRows) {
    const {
      appointmentRelationId, appointmentStartDate, appointmentEndDate,
      appointmentStatus, appointmentPaymentStatus, appointmentAgreedAmount,
      appointmentPatientId, accountingServiceRelationId, accountingServiceCode,
      accountingServiceName, userRelationId, userFirstName, userLastName,
      officeName, locationName, locationAddress, ...allocation
    } = row;
    const appointment: AppointmentDetails = {
      id: appointmentRelationId,
      startDate: appointmentStartDate,
      endDate: appointmentEndDate,
      status: appointmentStatus,
      paymentStatus: appointmentPaymentStatus,
      agreedAmount: appointmentAgreedAmount,
      patientId: appointmentPatientId,
      // Required scalar fields are non-null whenever the optional join exists.
      accountingService: accountingServiceRelationId === null
        ? null
        : {
            id: accountingServiceRelationId,
            code: accountingServiceCode!,
            name: accountingServiceName!,
          },
      user: { id: userRelationId, firstName: userFirstName, lastName: userLastName },
      office: { name: officeName, location: { name: locationName, address: locationAddress } },
    };
    const group = allocationsByIncome.get(allocation.incomeId) ?? [];
    group.push({ ...allocation, appointment });
    allocationsByIncome.set(allocation.incomeId, group);
  }

  const changeRequestsByIncome = new Map<string, ChangeRequestDetails[]>();
  for (const row of changeRequestRows) {
    const {
      requestedByRelationId, requestedByFirstName, requestedByLastName,
      reviewedByRelationId, reviewedByFirstName, reviewedByLastName,
      ...changeRequest
    } = row;
    const detail: ChangeRequestDetails = {
      ...changeRequest,
      requestedBy: {
        id: requestedByRelationId,
        firstName: requestedByFirstName,
        lastName: requestedByLastName,
      },
      reviewedBy: reviewedByRelationId === null
        ? null
        : {
            id: reviewedByRelationId,
            firstName: reviewedByFirstName!,
            lastName: reviewedByLastName!,
          },
    };
    const group = changeRequestsByIncome.get(changeRequest.incomeId) ?? [];
    group.push(detail);
    changeRequestsByIncome.set(changeRequest.incomeId, group);
  }

  const incomesById = new Map<string, IncomeDetails>();
  for (const row of incomeRows) {
    const {
      patientRelationId, patientFirstName, patientLastName, patientDni,
      createdByRelationId, createdByFirstName, createdByLastName, ...income
    } = row;
    incomesById.set(income.id, {
      ...income,
      patient: {
        id: patientRelationId,
        firstName: patientFirstName,
        lastName: patientLastName,
        dni: patientDni,
      },
      createdBy: {
        id: createdByRelationId,
        firstName: createdByFirstName,
        lastName: createdByLastName,
      },
      allocations: allocationsByIncome.get(income.id) ?? [],
      changeRequests: changeRequestsByIncome.get(income.id) ?? [],
    });
  }

  return ids.flatMap((id) => {
    const income = incomesById.get(id);
    return income ? [income] : [];
  });
};
