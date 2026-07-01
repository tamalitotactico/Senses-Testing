-- DrawSQL import file: Senses scheduling/calendar domain
-- Source: prisma/schema.prisma
-- Purpose: visualize the database area involved in appointment scheduling,
-- calendar rendering, availability, offices, psychologists, patients and leaves.
--
-- Import in DrawSQL:
-- 1. Open https://drawsql.app/diagrams
-- 2. Create/open a diagram
-- 3. File > Import
-- 4. Upload this DDL file

CREATE TYPE "RoleType" AS ENUM (
  'ADMIN',
  'ADMISSION',
  'PSYCHOLOGIST',
  'INTERNAL'
);

CREATE TYPE "Gender" AS ENUM (
  'MALE',
  'FEMALE',
  'LGBTQ',
  'NOT_SPECIFIED'
);

CREATE TYPE "MaritalStatus" AS ENUM (
  'SINGLE',
  'MARRIED',
  'WIDOWED',
  'DIVORCED',
  'COHABITANT'
);

CREATE TYPE "AppointmentStatus" AS ENUM (
  'PENDING',
  'CANCELED',
  'DONE',
  'IN_PROGRESS'
);

CREATE TYPE "WeekDay" AS ENUM (
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY'
);

CREATE TYPE "AppointmentType" AS ENUM (
  'PARTICULAR',
  'SOCIAL'
);

CREATE TABLE "Region" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Region_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Province" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "regionId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Province_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Province_regionId_fkey"
    FOREIGN KEY ("regionId") REFERENCES "Region"("id")
);

CREATE TABLE "District" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "provinceId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "District_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "District_provinceId_fkey"
    FOREIGN KEY ("provinceId") REFERENCES "Province"("id")
);

CREATE TABLE "Location" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "address" TEXT NOT NULL,
  "districtId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Location_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Location_districtId_fkey"
    FOREIGN KEY ("districtId") REFERENCES "District"("id")
);

CREATE TABLE "Office" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "capacity" INTEGER NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "locationId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Office_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Office_locationId_fkey"
    FOREIGN KEY ("locationId") REFERENCES "Location"("id")
);

CREATE TABLE "Role" (
  "id" TEXT NOT NULL,
  "name" "RoleType" NOT NULL,
  CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "User" (
  "id" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "dni" VARCHAR(8) NOT NULL,
  "email" TEXT NOT NULL,
  "password" TEXT NOT NULL,
  "csp" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "isEmailVerified" BOOLEAN NOT NULL DEFAULT false,
  "psychologistId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "User_psychologistId_fkey"
    FOREIGN KEY ("psychologistId") REFERENCES "User"("id")
);

CREATE UNIQUE INDEX "User_dni_key" ON "User"("dni");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

CREATE TABLE "UserRole" (
  "userId" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  CONSTRAINT "UserRole_pkey" PRIMARY KEY ("userId", "roleId"),
  CONSTRAINT "UserRole_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id"),
  CONSTRAINT "UserRole_roleId_fkey"
    FOREIGN KEY ("roleId") REFERENCES "Role"("id")
);

CREATE TABLE "Patient" (
  "id" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "dni" VARCHAR(8) NOT NULL,
  "gender" "Gender" NOT NULL,
  "birthdate" TIMESTAMP(3) NOT NULL,
  "educationLevel" TEXT NOT NULL,
  "birthPlace" TEXT NOT NULL,
  "occupation" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "maritalStatus" "MaritalStatus" NOT NULL,
  "religion" TEXT,
  "occupationLocation" TEXT NOT NULL,
  "phoneNumber" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "parentFullName" TEXT,
  "parentDni" VARCHAR(8),
  "parentPhoneNumber" TEXT,
  "districtId" TEXT NOT NULL,
  "psychologistId" TEXT,
  "clinicalHistoryId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Patient_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Patient_districtId_fkey"
    FOREIGN KEY ("districtId") REFERENCES "District"("id"),
  CONSTRAINT "Patient_psychologistId_fkey"
    FOREIGN KEY ("psychologistId") REFERENCES "User"("id")
);

CREATE UNIQUE INDEX "Patient_dni_key" ON "Patient"("dni");
CREATE UNIQUE INDEX "Patient_clinicalHistoryId_key" ON "Patient"("clinicalHistoryId");

CREATE TABLE "WorkSchedule" (
  "id" TEXT NOT NULL,
  "day" "WeekDay" NOT NULL,
  "startTime" TIMESTAMP(3) NOT NULL,
  "endTime" TIMESTAMP(3) NOT NULL,
  "userId" TEXT NOT NULL,
  "officeId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WorkSchedule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkSchedule_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id"),
  CONSTRAINT "WorkSchedule_officeId_fkey"
    FOREIGN KEY ("officeId") REFERENCES "Office"("id")
);

CREATE TABLE "EmployeeLeave" (
  "id" TEXT NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "reason" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmployeeLeave_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EmployeeLeave_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
);

CREATE TABLE "Appointment" (
  "id" TEXT NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "status" "AppointmentStatus" NOT NULL DEFAULT 'PENDING',
  "officeId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "type" "AppointmentType" NOT NULL DEFAULT 'PARTICULAR',
  CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Appointment_officeId_fkey"
    FOREIGN KEY ("officeId") REFERENCES "Office"("id"),
  CONSTRAINT "Appointment_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id"),
  CONSTRAINT "Appointment_patientId_fkey"
    FOREIGN KEY ("patientId") REFERENCES "Patient"("id")
);

-- Recommended indexes for real-time availability/calendar queries.
-- They are documented here for discussion; do not treat them as current DB state
-- unless you later decide to add a migration.
--
-- CREATE INDEX "Appointment_userId_startDate_endDate_idx"
--   ON "Appointment"("userId", "startDate", "endDate");
-- CREATE INDEX "Appointment_officeId_startDate_endDate_idx"
--   ON "Appointment"("officeId", "startDate", "endDate");
-- CREATE INDEX "EmployeeLeave_userId_startDate_endDate_idx"
--   ON "EmployeeLeave"("userId", "startDate", "endDate");
-- CREATE INDEX "WorkSchedule_userId_day_idx"
--   ON "WorkSchedule"("userId", "day");
-- CREATE INDEX "WorkSchedule_officeId_day_idx"
--   ON "WorkSchedule"("officeId", "day");
