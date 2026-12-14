-- AlterEnum
ALTER TYPE "AttendanceDayStatus" ADD VALUE 'PENDIENTE';

-- AlterTable
ALTER TABLE "AttendanceDay" ADD COLUMN "isClosed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AttendanceDay" ADD COLUMN "closedAt" TIMESTAMPTZ(3);
