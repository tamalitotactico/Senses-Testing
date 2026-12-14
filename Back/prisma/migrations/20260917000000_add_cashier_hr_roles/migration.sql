-- Preserve existing ACCOUNTANT assignments while adopting the final business
-- role name from HU-0015.
ALTER TYPE "RoleType" RENAME VALUE 'ACCOUNTANT' TO 'CASHIER';
ALTER TYPE "RoleType" ADD VALUE IF NOT EXISTS 'HR';
