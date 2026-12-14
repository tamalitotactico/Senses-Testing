-- AlterTable: optional sede per staff attendance block
ALTER TABLE "StaffSchedule" ADD COLUMN "locationId" TEXT;

-- AddForeignKey
ALTER TABLE "StaffSchedule" ADD CONSTRAINT "StaffSchedule_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
