-- CreateEnum
CREATE TYPE "AppointmentReminderChannel" AS ENUM ('SMS', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "AppointmentReminderStatus" AS ENUM ('PENDING', 'CLAIMED', 'SENDING', 'ACCEPTED', 'DELIVERED', 'UNDELIVERABLE', 'SIMULATED', 'CANCELED', 'SKIPPED', 'FAILED', 'UNKNOWN');

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "reminderVersion" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "AppointmentReminder" (
    "id" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "leadMinutes" INTEGER NOT NULL,
    "channel" "AppointmentReminderChannel" NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "appointmentStartAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "AppointmentReminderStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL,
    "leaseUntil" TIMESTAMPTZ(3),
    "claimToken" TEXT,
    "recipient" TEXT,
    "provider" TEXT,
    "providerMessageId" TEXT,
    "providerStatus" TEXT,
    "acceptedAt" TIMESTAMPTZ(3),
    "deliveredAt" TIMESTAMPTZ(3),
    "receiptCheckedAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AppointmentReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AppointmentReminder_status_scheduledAt_idx" ON "AppointmentReminder"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "AppointmentReminder_status_nextAttemptAt_idx" ON "AppointmentReminder"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "AppointmentReminder_status_leaseUntil_idx" ON "AppointmentReminder"("status", "leaseUntil");

-- CreateIndex
CREATE INDEX "AppointmentReminder_status_receiptCheckedAt_idx" ON "AppointmentReminder"("status", "receiptCheckedAt");

-- CreateIndex
CREATE INDEX "AppointmentReminder_provider_providerMessageId_idx" ON "AppointmentReminder"("provider", "providerMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "AppointmentReminder_appointmentId_version_leadMinutes_chann_key" ON "AppointmentReminder"("appointmentId", "version", "leadMinutes", "channel");

-- AddForeignKey
ALTER TABLE "AppointmentReminder" ADD CONSTRAINT "AppointmentReminder_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Dedicated opt-in catalog; never grant consent to existing patients.
INSERT INTO "ConsentType" ("id", "code", "name", "isActive", "createdAt", "updatedAt")
VALUES ('d2a408ae-4039-4d37-bdd2-d07105ec14a7', 'WHATSAPP_APPOINTMENT_REMINDERS',
        'Recordatorios de citas por WhatsApp', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
