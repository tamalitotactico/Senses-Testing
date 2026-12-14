CREATE TABLE "WhatsAppStatusEvent" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "eventKey" TEXT NOT NULL,
  "reminderId" TEXT,
  "providerMessageId" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "errorCode" INTEGER,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL,
  "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMPTZ(3),
  "lastError" TEXT
);
CREATE UNIQUE INDEX "WhatsAppStatusEvent_eventKey_key" ON "WhatsAppStatusEvent"("eventKey");
CREATE INDEX "WhatsAppStatusEvent_processedAt_nextAttemptAt_idx" ON "WhatsAppStatusEvent"("processedAt", "nextAttemptAt");
CREATE INDEX "WhatsAppStatusEvent_providerMessageId_idx" ON "WhatsAppStatusEvent"("providerMessageId");
