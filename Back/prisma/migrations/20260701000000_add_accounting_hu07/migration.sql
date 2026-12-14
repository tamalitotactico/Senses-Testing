-- CreateEnum
CREATE TYPE "AppointmentPaymentStatus" AS ENUM ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'REFUND_PENDING', 'REFUNDED');

-- CreateEnum
CREATE TYPE "AccountingPaymentMethod" AS ENUM ('YAPE', 'PLIN', 'CASH', 'BANK_TRANSFER', 'CARD');

-- CreateEnum
CREATE TYPE "AccountingIncomeStatus" AS ENUM ('ISSUED', 'CANCELLATION_REQUESTED', 'CORRECTION_REQUESTED', 'PARTIALLY_REFUNDED', 'CANCELED', 'CORRECTED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "AccountingIncomeAllocationStatus" AS ENUM ('ACTIVE', 'REFUND_PENDING', 'REFUNDED');

-- CreateEnum
CREATE TYPE "AccountingExpenseType" AS ENUM ('FIXED', 'VARIABLE', 'ASSET');

-- CreateEnum
CREATE TYPE "AccountingExpenseReceiptType" AS ENUM ('INVOICE', 'ELECTRONIC_RECEIPT', 'TICKET', 'SCREENSHOT', 'NO_RECEIPT');

-- CreateEnum
CREATE TYPE "AccountingExpensePurpose" AS ENUM ('SERVICES', 'MATERIALS', 'TAXES', 'OTHER');

-- CreateEnum
CREATE TYPE "AccountingExpenseStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AccountingSequenceType" AS ENUM ('INCOME_RECEIPT', 'EXPENSE_RECORD');

-- CreateEnum
CREATE TYPE "ReceiptChangeType" AS ENUM ('CANCELLATION', 'CORRECTION', 'REFUND');

-- CreateEnum
CREATE TYPE "ReceiptChangeStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "CommissionPaymentStatus" AS ENUM ('PENDING', 'READY_FOR_PAYMENT', 'PAID');

-- CreateEnum
CREATE TYPE "AccountingMonthlyCloseStatus" AS ENUM ('OPEN', 'PENDING_REVIEW', 'OBSERVED', 'APPROVED', 'CLOSED');

-- AlterEnum
ALTER TYPE "RoleType" ADD VALUE 'ACCOUNTANT';

-- AlterEnum
ALTER TYPE "AppointmentType" ADD VALUE 'AGREEMENT';

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "accountingServiceId" TEXT,
ADD COLUMN     "agreedAmount" DECIMAL(12,2),
ADD COLUMN     "paymentStatus" "AppointmentPaymentStatus" NOT NULL DEFAULT 'UNPAID';

-- CreateTable
CREATE TABLE "AccountingService" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "defaultPrice" DECIMAL(12,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingIncome" (
    "id" TEXT NOT NULL,
    "series" VARCHAR(10) NOT NULL,
    "receiptNumber" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientName" TEXT NOT NULL,
    "clientDocument" VARCHAR(20),
    "clientPhone" VARCHAR(20),
    "patientId" TEXT NOT NULL,
    "patientNameSnapshot" TEXT NOT NULL,
    "patientDocumentSnapshot" VARCHAR(20) NOT NULL,
    "clinicalHistoryNumberSnapshot" INTEGER,
    "paymentMethod" "AccountingPaymentMethod" NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "taxAmount" DECIMAL(12,2) NOT NULL,
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "pdfUrl" TEXT,
    "status" "AccountingIncomeStatus" NOT NULL DEFAULT 'ISSUED',
    "createdById" TEXT NOT NULL,
    "monthlyCloseId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingIncome_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingIncomeAllocation" (
    "id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "serviceNameSnapshot" TEXT NOT NULL,
    "psychologistNameSnapshot" TEXT NOT NULL,
    "appointmentTypeSnapshot" "AppointmentType" NOT NULL,
    "status" "AccountingIncomeAllocationStatus" NOT NULL DEFAULT 'ACTIVE',
    "refundedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "incomeId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingIncomeAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingExpense" (
    "id" TEXT NOT NULL,
    "series" VARCHAR(10) NOT NULL,
    "expenseNumber" INTEGER NOT NULL,
    "expenseDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" "AccountingExpenseType" NOT NULL,
    "concept" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "purpose" "AccountingExpensePurpose" NOT NULL,
    "supplierName" TEXT,
    "supplierDocument" VARCHAR(20),
    "receiptType" "AccountingExpenseReceiptType" NOT NULL,
    "receiptNumber" TEXT,
    "paymentMethod" "AccountingPaymentMethod" NOT NULL,
    "evidenceUrl" TEXT,
    "observations" TEXT,
    "responsibleId" TEXT,
    "registeredById" TEXT NOT NULL,
    "status" "AccountingExpenseStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewComment" TEXT,
    "monthlyCloseId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingSequence" (
    "id" TEXT NOT NULL,
    "documentType" "AccountingSequenceType" NOT NULL,
    "series" VARCHAR(10) NOT NULL,
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptChangeRequest" (
    "id" TEXT NOT NULL,
    "type" "ReceiptChangeType" NOT NULL,
    "reason" TEXT NOT NULL,
    "requestedAmount" DECIMAL(12,2),
    "status" "ReceiptChangeStatus" NOT NULL DEFAULT 'PENDING',
    "incomeId" TEXT NOT NULL,
    "allocationId" TEXT,
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewComment" TEXT,
    "replacementIncomeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReceiptChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PsychologistCommissionRate" (
    "id" TEXT NOT NULL,
    "percentage" DECIMAL(5,2) NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "psychologistId" TEXT NOT NULL,
    "configuredById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PsychologistCommissionRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PsychologistCommission" (
    "id" TEXT NOT NULL,
    "grossIncome" DECIMAL(12,2) NOT NULL,
    "commissionRate" DECIMAL(5,2) NOT NULL,
    "commissionAmount" DECIMAL(12,2) NOT NULL,
    "sensesAmount" DECIMAL(12,2) NOT NULL,
    "taxAmount" DECIMAL(12,2) NOT NULL,
    "otherCosts" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "paymentStatus" "CommissionPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "monthlyCloseId" TEXT NOT NULL,
    "psychologistId" TEXT NOT NULL,
    "paidById" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PsychologistCommission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingMonthlyClose" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" "AccountingMonthlyCloseStatus" NOT NULL DEFAULT 'OPEN',
    "openingBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalIncome" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalExpense" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "closingBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "reportPackageUrl" TEXT,
    "accountantNotes" TEXT,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingMonthlyClose_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingAuditLog" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "previousData" JSONB,
    "newData" JSONB,
    "performedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountingAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountingService_code_key" ON "AccountingService"("code");

-- CreateIndex
CREATE INDEX "AccountingService_isActive_idx" ON "AccountingService"("isActive");

-- CreateIndex
CREATE INDEX "AccountingIncome_paidAt_idx" ON "AccountingIncome"("paidAt");

-- CreateIndex
CREATE INDEX "AccountingIncome_patientId_idx" ON "AccountingIncome"("patientId");

-- CreateIndex
CREATE INDEX "AccountingIncome_paymentMethod_idx" ON "AccountingIncome"("paymentMethod");

-- CreateIndex
CREATE INDEX "AccountingIncome_status_idx" ON "AccountingIncome"("status");

-- CreateIndex
CREATE INDEX "AccountingIncome_createdById_idx" ON "AccountingIncome"("createdById");

-- CreateIndex
CREATE INDEX "AccountingIncome_monthlyCloseId_idx" ON "AccountingIncome"("monthlyCloseId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingIncome_series_receiptNumber_key" ON "AccountingIncome"("series", "receiptNumber");

-- CreateIndex
CREATE INDEX "AccountingIncomeAllocation_appointmentId_status_idx" ON "AccountingIncomeAllocation"("appointmentId", "status");

-- CreateIndex
CREATE INDEX "AccountingIncomeAllocation_incomeId_status_idx" ON "AccountingIncomeAllocation"("incomeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingIncomeAllocation_incomeId_appointmentId_key" ON "AccountingIncomeAllocation"("incomeId", "appointmentId");

-- CreateIndex
CREATE INDEX "AccountingExpense_expenseDate_idx" ON "AccountingExpense"("expenseDate");

-- CreateIndex
CREATE INDEX "AccountingExpense_type_idx" ON "AccountingExpense"("type");

-- CreateIndex
CREATE INDEX "AccountingExpense_status_idx" ON "AccountingExpense"("status");

-- CreateIndex
CREATE INDEX "AccountingExpense_paymentMethod_idx" ON "AccountingExpense"("paymentMethod");

-- CreateIndex
CREATE INDEX "AccountingExpense_responsibleId_idx" ON "AccountingExpense"("responsibleId");

-- CreateIndex
CREATE INDEX "AccountingExpense_registeredById_idx" ON "AccountingExpense"("registeredById");

-- CreateIndex
CREATE INDEX "AccountingExpense_monthlyCloseId_idx" ON "AccountingExpense"("monthlyCloseId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingExpense_series_expenseNumber_key" ON "AccountingExpense"("series", "expenseNumber");

-- CreateIndex
CREATE INDEX "AccountingSequence_isActive_idx" ON "AccountingSequence"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingSequence_documentType_series_key" ON "AccountingSequence"("documentType", "series");

-- CreateIndex
CREATE INDEX "ReceiptChangeRequest_incomeId_status_idx" ON "ReceiptChangeRequest"("incomeId", "status");

-- CreateIndex
CREATE INDEX "ReceiptChangeRequest_allocationId_idx" ON "ReceiptChangeRequest"("allocationId");

-- CreateIndex
CREATE INDEX "ReceiptChangeRequest_requestedById_idx" ON "ReceiptChangeRequest"("requestedById");

-- CreateIndex
CREATE INDEX "ReceiptChangeRequest_reviewedById_idx" ON "ReceiptChangeRequest"("reviewedById");

-- CreateIndex
CREATE INDEX "PsychologistCommissionRate_psychologistId_validFrom_validTo_idx" ON "PsychologistCommissionRate"("psychologistId", "validFrom", "validTo");

-- CreateIndex
CREATE INDEX "PsychologistCommissionRate_isActive_idx" ON "PsychologistCommissionRate"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "PsychologistCommissionRate_psychologistId_validFrom_key" ON "PsychologistCommissionRate"("psychologistId", "validFrom");

-- CreateIndex
CREATE INDEX "PsychologistCommission_psychologistId_idx" ON "PsychologistCommission"("psychologistId");

-- CreateIndex
CREATE INDEX "PsychologistCommission_paymentStatus_idx" ON "PsychologistCommission"("paymentStatus");

-- CreateIndex
CREATE INDEX "PsychologistCommission_paidById_idx" ON "PsychologistCommission"("paidById");

-- CreateIndex
CREATE UNIQUE INDEX "PsychologistCommission_monthlyCloseId_psychologistId_key" ON "PsychologistCommission"("monthlyCloseId", "psychologistId");

-- CreateIndex
CREATE INDEX "AccountingMonthlyClose_status_idx" ON "AccountingMonthlyClose"("status");

-- CreateIndex
CREATE INDEX "AccountingMonthlyClose_submittedById_idx" ON "AccountingMonthlyClose"("submittedById");

-- CreateIndex
CREATE INDEX "AccountingMonthlyClose_reviewedById_idx" ON "AccountingMonthlyClose"("reviewedById");

-- CreateIndex
CREATE INDEX "AccountingMonthlyClose_closedById_idx" ON "AccountingMonthlyClose"("closedById");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingMonthlyClose_year_month_key" ON "AccountingMonthlyClose"("year", "month");

-- CreateIndex
CREATE INDEX "AccountingAuditLog_entityType_entityId_createdAt_idx" ON "AccountingAuditLog"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "AccountingAuditLog_performedById_createdAt_idx" ON "AccountingAuditLog"("performedById", "createdAt");

-- CreateIndex
CREATE INDEX "Appointment_accountingServiceId_idx" ON "Appointment"("accountingServiceId");

-- CreateIndex
CREATE INDEX "Appointment_paymentStatus_idx" ON "Appointment"("paymentStatus");

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_accountingServiceId_fkey" FOREIGN KEY ("accountingServiceId") REFERENCES "AccountingService"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingIncome" ADD CONSTRAINT "AccountingIncome_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingIncome" ADD CONSTRAINT "AccountingIncome_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingIncome" ADD CONSTRAINT "AccountingIncome_monthlyCloseId_fkey" FOREIGN KEY ("monthlyCloseId") REFERENCES "AccountingMonthlyClose"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingIncomeAllocation" ADD CONSTRAINT "AccountingIncomeAllocation_incomeId_fkey" FOREIGN KEY ("incomeId") REFERENCES "AccountingIncome"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingIncomeAllocation" ADD CONSTRAINT "AccountingIncomeAllocation_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExpense" ADD CONSTRAINT "AccountingExpense_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExpense" ADD CONSTRAINT "AccountingExpense_registeredById_fkey" FOREIGN KEY ("registeredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExpense" ADD CONSTRAINT "AccountingExpense_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExpense" ADD CONSTRAINT "AccountingExpense_monthlyCloseId_fkey" FOREIGN KEY ("monthlyCloseId") REFERENCES "AccountingMonthlyClose"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptChangeRequest" ADD CONSTRAINT "ReceiptChangeRequest_incomeId_fkey" FOREIGN KEY ("incomeId") REFERENCES "AccountingIncome"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptChangeRequest" ADD CONSTRAINT "ReceiptChangeRequest_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "AccountingIncomeAllocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptChangeRequest" ADD CONSTRAINT "ReceiptChangeRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptChangeRequest" ADD CONSTRAINT "ReceiptChangeRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptChangeRequest" ADD CONSTRAINT "ReceiptChangeRequest_replacementIncomeId_fkey" FOREIGN KEY ("replacementIncomeId") REFERENCES "AccountingIncome"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PsychologistCommissionRate" ADD CONSTRAINT "PsychologistCommissionRate_psychologistId_fkey" FOREIGN KEY ("psychologistId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PsychologistCommissionRate" ADD CONSTRAINT "PsychologistCommissionRate_configuredById_fkey" FOREIGN KEY ("configuredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PsychologistCommission" ADD CONSTRAINT "PsychologistCommission_monthlyCloseId_fkey" FOREIGN KEY ("monthlyCloseId") REFERENCES "AccountingMonthlyClose"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PsychologistCommission" ADD CONSTRAINT "PsychologistCommission_psychologistId_fkey" FOREIGN KEY ("psychologistId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PsychologistCommission" ADD CONSTRAINT "PsychologistCommission_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingMonthlyClose" ADD CONSTRAINT "AccountingMonthlyClose_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingMonthlyClose" ADD CONSTRAINT "AccountingMonthlyClose_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingMonthlyClose" ADD CONSTRAINT "AccountingMonthlyClose_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingAuditLog" ADD CONSTRAINT "AccountingAuditLog_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddCheckConstraint
ALTER TABLE "Appointment"
ADD CONSTRAINT "Appointment_agreedAmount_check"
CHECK ("agreedAmount" IS NULL OR "agreedAmount" > 0);

-- AddCheckConstraint
ALTER TABLE "AccountingService"
ADD CONSTRAINT "AccountingService_defaultPrice_check"
CHECK ("defaultPrice" IS NULL OR "defaultPrice" > 0);

-- AddCheckConstraint
ALTER TABLE "AccountingIncome"
ADD CONSTRAINT "AccountingIncome_amounts_check"
CHECK (
  "receiptNumber" > 0
  AND "subtotal" >= 0
  AND "taxRate" >= 0
  AND "taxRate" <= 100
  AND "taxAmount" >= 0
  AND "totalAmount" > 0
  AND "subtotal" + "taxAmount" = "totalAmount"
);

-- AddCheckConstraint
ALTER TABLE "AccountingIncomeAllocation"
ADD CONSTRAINT "AccountingIncomeAllocation_amounts_check"
CHECK (
  "amount" > 0
  AND "refundedAmount" >= 0
  AND "refundedAmount" <= "amount"
);

-- AddCheckConstraint
ALTER TABLE "AccountingExpense"
ADD CONSTRAINT "AccountingExpense_amount_check"
CHECK ("expenseNumber" > 0 AND "amount" > 0);

-- AddCheckConstraint
ALTER TABLE "AccountingSequence"
ADD CONSTRAINT "AccountingSequence_nextNumber_check"
CHECK ("nextNumber" > 0);

-- AddCheckConstraint
ALTER TABLE "ReceiptChangeRequest"
ADD CONSTRAINT "ReceiptChangeRequest_requestedAmount_check"
CHECK ("requestedAmount" IS NULL OR "requestedAmount" > 0);

-- AddCheckConstraint
ALTER TABLE "PsychologistCommissionRate"
ADD CONSTRAINT "PsychologistCommissionRate_values_check"
CHECK (
  "percentage" >= 0
  AND "percentage" <= 100
  AND ("validTo" IS NULL OR "validTo" > "validFrom")
);

-- AddCheckConstraint
ALTER TABLE "PsychologistCommission"
ADD CONSTRAINT "PsychologistCommission_amounts_check"
CHECK (
  "grossIncome" >= 0
  AND "commissionRate" >= 0
  AND "commissionRate" <= 100
  AND "commissionAmount" >= 0
  AND "sensesAmount" >= 0
  AND "taxAmount" >= 0
  AND "otherCosts" >= 0
  AND "commissionAmount" + "sensesAmount" + "taxAmount" + "otherCosts" = "grossIncome"
);

-- AddCheckConstraint
ALTER TABLE "AccountingMonthlyClose"
ADD CONSTRAINT "AccountingMonthlyClose_period_and_totals_check"
CHECK (
  "month" BETWEEN 1 AND 12
  AND "totalIncome" >= 0
  AND "totalExpense" >= 0
);
