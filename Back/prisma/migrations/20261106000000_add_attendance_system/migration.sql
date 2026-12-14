-- CreateEnum
CREATE TYPE "AttendanceType" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "AttendanceSource" AS ENUM ('DNI_MANUAL', 'BARCODE', 'BIOMETRIC', 'MANUAL_ENTRY');

-- CreateEnum
CREATE TYPE "AttendanceDayStatus" AS ENUM ('PUNTUAL', 'TARDANZA', 'SALIDA_ANTICIPADA', 'INCOMPLETO', 'AUSENTE', 'PERMISO', 'SIN_HORARIO', 'NO_LABORABLE');

-- AlterTable User
ALTER TABLE "User" ADD COLUMN "attendanceRequired" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable AttendanceRecord
CREATE TABLE "AttendanceRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "AttendanceType" NOT NULL,
    "punchedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" "AttendanceSource" NOT NULL,
    "operatorId" TEXT,
    "stationLabel" TEXT,
    "deviceId" TEXT,
    "reason" TEXT,
    "voidedAt" TIMESTAMPTZ(3),
    "voidedById" TEXT,
    "voidReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AttendanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable AttendanceDay
CREATE TABLE "AttendanceDay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "expectedStart" TEXT,
    "expectedEnd" TEXT,
    "expectedMinutes" INTEGER,
    "firstIn" TIMESTAMPTZ(3),
    "lastOut" TIMESTAMPTZ(3),
    "workedMinutes" INTEGER NOT NULL DEFAULT 0,
    "lateMinutes" INTEGER NOT NULL DEFAULT 0,
    "earlyLeaveMinutes" INTEGER NOT NULL DEFAULT 0,
    "status" "AttendanceDayStatus" NOT NULL,
    "lateToleranceApplied" INTEGER,
    "earlyToleranceApplied" INTEGER,
    "leaveId" TEXT,
    "isJustified" BOOLEAN NOT NULL DEFAULT false,
    "justification" TEXT,
    "justifiedById" TEXT,
    "justifiedAt" TIMESTAMPTZ(3),
    "computedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable AttendancePolicy
CREATE TABLE "AttendancePolicy" (
    "id" TEXT NOT NULL,
    "lateToleranceMinutes" INTEGER NOT NULL DEFAULT 10,
    "earlyLeaveToleranceMinutes" INTEGER NOT NULL DEFAULT 5,
    "antiDoublePunchSeconds" INTEGER NOT NULL DEFAULT 60,
    "undoWindowMinutes" INTEGER NOT NULL DEFAULT 2,
    "dailyCloseTime" TEXT NOT NULL DEFAULT '23:30',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AttendancePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable AttendanceNonWorkingDay
CREATE TABLE "AttendanceNonWorkingDay" (
    "id" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AttendanceNonWorkingDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable StaffSchedule
CREATE TABLE "StaffSchedule" (
    "id" TEXT NOT NULL,
    "day" "WeekDay" NOT NULL,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndexes
CREATE INDEX "AttendanceRecord_userId_punchedAt_idx" ON "AttendanceRecord"("userId", "punchedAt");
CREATE INDEX "AttendanceRecord_punchedAt_idx" ON "AttendanceRecord"("punchedAt");

CREATE UNIQUE INDEX "AttendanceDay_userId_date_key" ON "AttendanceDay"("userId", "date");
CREATE INDEX "AttendanceDay_date_idx" ON "AttendanceDay"("date");
CREATE INDEX "AttendanceDay_status_idx" ON "AttendanceDay"("status");

CREATE UNIQUE INDEX "AttendanceNonWorkingDay_date_key" ON "AttendanceNonWorkingDay"("date");

CREATE INDEX "StaffSchedule_userId_day_idx" ON "StaffSchedule"("userId", "day");

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AttendanceDay" ADD CONSTRAINT "AttendanceDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceDay" ADD CONSTRAINT "AttendanceDay_leaveId_fkey" FOREIGN KEY ("leaveId") REFERENCES "EmployeeLeave"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AttendanceDay" ADD CONSTRAINT "AttendanceDay_justifiedById_fkey" FOREIGN KEY ("justifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StaffSchedule" ADD CONSTRAINT "StaffSchedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Business rule from prompt: set attendanceRequired = false for ADMIN role users
UPDATE "User"
SET "attendanceRequired" = false
WHERE "id" IN (
    SELECT ur."userId"
    FROM "UserRole" ur
    JOIN "Role" r ON ur."roleId" = r."id"
    WHERE r."name" = 'ADMIN'
);

-- Seed default policy if none exists
INSERT INTO "AttendancePolicy" (
    "id",
    "lateToleranceMinutes",
    "earlyLeaveToleranceMinutes",
    "antiDoublePunchSeconds",
    "undoWindowMinutes",
    "dailyCloseTime",
    "createdAt",
    "updatedAt"
)
SELECT
    gen_random_uuid(),
    10,
    5,
    60,
    2,
    '23:30',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "AttendancePolicy");
