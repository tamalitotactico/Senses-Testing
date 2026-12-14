-- Commit enum additions before using them in data updates or constraints.
BEGIN;
ALTER TYPE "SuggestionArea" ADD VALUE IF NOT EXISTS 'PSYCHOLOGISTS_IN_TRAINING';
ALTER TYPE "SuggestionRespondentType" ADD VALUE IF NOT EXISTS 'PATIENT';
ALTER TYPE "SuggestionRespondentType" ADD VALUE IF NOT EXISTS 'COMPANION';
ALTER TYPE "SuggestionRespondentType" ADD VALUE IF NOT EXISTS 'PSYCHOLOGIST_IN_TRAINING';
ALTER TYPE "SuggestionRespondentType" ADD VALUE IF NOT EXISTS 'OTHER';
ALTER TYPE "SuggestionStatus" ADD VALUE IF NOT EXISTS 'IN_ANALYSIS';
ALTER TYPE "SuggestionStatus" ADD VALUE IF NOT EXISTS 'ACTION_PLANNED';
ALTER TYPE "SuggestionStatus" ADD VALUE IF NOT EXISTS 'FOLLOW_UP';
ALTER TYPE "SuggestionStatus" ADD VALUE IF NOT EXISTS 'CLOSED';
COMMIT;

BEGIN;
CREATE TYPE "SuggestionChannel" AS ENUM ('SYSTEM', 'PUBLIC_FORM', 'PHYSICAL_FORM');
CREATE TYPE "SuggestionPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE "SuggestionClosureReason" AS ENUM ('RESOLVED', 'PARTIALLY_RESOLVED', 'UNRESOLVED', 'ADMINISTRATIVE');
CREATE TYPE "SuggestionHistoryEvent" AS ENUM ('RECEIVED', 'CLASSIFIED', 'STATUS_CHANGED', 'ACTION_ADDED', 'CLOSED', 'REOPENED');

ALTER TABLE "Suggestion"
    ALTER COLUMN "category" DROP NOT NULL,
    ALTER COLUMN "perceivedImportance" DROP NOT NULL,
    ADD COLUMN "respondentTypeOther" TEXT,
    ADD COLUMN "areaOther" TEXT,
    ADD COLUMN "channel" "SuggestionChannel" NOT NULL DEFAULT 'SYSTEM',
    ADD COLUMN "priority" "SuggestionPriority",
    ADD COLUMN "responsible" TEXT,
    ADD COLUMN "resultScore" INTEGER,
    ADD COLUMN "closureReason" "SuggestionClosureReason",
    ADD COLUMN "closureJustification" TEXT,
    ADD COLUMN "closedAt" TIMESTAMPTZ(3),
    DROP CONSTRAINT "Suggestion_author_anonymity",
    DROP CONSTRAINT "Suggestion_contact_consent";

-- An archived item was not necessarily resolved. Preserve all original history
-- and place legacy processed items in analysis without inventing closure data.
UPDATE "Suggestion" SET "status" = 'IN_ANALYSIS'
WHERE "status" IN ('READ', 'IN_REVIEW', 'ARCHIVED');

ALTER TABLE "Suggestion"
    ADD CONSTRAINT "Suggestion_author_anonymity" CHECK (
        ("isAnonymous" AND "authorId" IS NULL AND NOT "contactConsent")
        OR (NOT "isAnonymous" AND ("channel" <> 'SYSTEM' OR "authorId" IS NOT NULL))
    ),
    ADD CONSTRAINT "Suggestion_contact_consent" CHECK (
        (NOT "contactConsent" AND "contactName" IS NULL AND "contactPhone" IS NULL AND "contactConsentAt" IS NULL)
        OR ("contactConsent" AND NOT "isAnonymous" AND "contactConsentAt" IS NOT NULL
            AND ("contactPhone" IS NULL OR "contactPhone" ~ '^\+[1-9][0-9]{1,14}$'))
    ),
    ADD CONSTRAINT "Suggestion_importance_required" CHECK (
        "channel" = 'PHYSICAL_FORM' OR "perceivedImportance" IS NOT NULL
    ),
    ADD CONSTRAINT "Suggestion_active_status" CHECK (
        "status" IN ('NEW', 'IN_ANALYSIS', 'ACTION_PLANNED', 'FOLLOW_UP', 'CLOSED')
    ),
    ADD CONSTRAINT "Suggestion_result_score" CHECK (
        "resultScore" IS NULL OR "resultScore" BETWEEN 1 AND 3
    ),
    ADD CONSTRAINT "Suggestion_closure" CHECK (
        ("status" = 'CLOSED' AND "closedAt" IS NOT NULL AND "closureReason" IS NOT NULL AND "resultScore" IS NOT NULL
            AND ("closureReason" <> 'ADMINISTRATIVE' OR ("closureJustification" IS NOT NULL AND length(btrim("closureJustification")) > 0)))
        OR ("status" <> 'CLOSED' AND "closedAt" IS NULL AND "closureReason" IS NULL AND "resultScore" IS NULL AND "closureJustification" IS NULL)
    );

ALTER TABLE "SuggestionStatusHistory"
    ADD COLUMN "event" "SuggestionHistoryEvent" NOT NULL DEFAULT 'STATUS_CHANGED',
    ADD COLUMN "details" JSONB,
    ALTER COLUMN "changedById" DROP NOT NULL,
    DROP CONSTRAINT "SuggestionStatusHistory_version_positive",
    DROP CONSTRAINT "SuggestionStatusHistory_transition";

ALTER TABLE "SuggestionStatusHistory"
    ADD CONSTRAINT "SuggestionStatusHistory_version_positive" CHECK (
        ("event" = 'RECEIVED' AND "version" = 1)
        OR ("event" <> 'RECEIVED' AND "version" >= 2)
    ),
    ADD CONSTRAINT "SuggestionStatusHistory_actor_required" CHECK (
        "event" = 'RECEIVED' OR "changedById" IS NOT NULL
    ),
    ADD CONSTRAINT "SuggestionStatusHistory_transition" CHECK (
        ("event" = 'RECEIVED' AND "fromStatus" = 'NEW' AND "toStatus" = 'NEW')
        OR ("event" IN ('CLASSIFIED', 'STATUS_CHANGED')
            AND "fromStatus" IN ('NEW', 'IN_ANALYSIS', 'ACTION_PLANNED', 'FOLLOW_UP')
            AND "toStatus" IN ('NEW', 'IN_ANALYSIS', 'ACTION_PLANNED', 'FOLLOW_UP'))
        OR ("event" = 'ACTION_ADDED' AND (
            ("fromStatus" IN ('NEW', 'IN_ANALYSIS') AND "toStatus" = 'ACTION_PLANNED')
            OR ("fromStatus" IN ('ACTION_PLANNED', 'FOLLOW_UP') AND "fromStatus" = "toStatus")
        ))
        OR ("event" = 'CLOSED' AND "fromStatus" IN ('NEW', 'IN_ANALYSIS', 'ACTION_PLANNED', 'FOLLOW_UP') AND "toStatus" = 'CLOSED')
        OR ("event" = 'REOPENED' AND "fromStatus" = 'CLOSED' AND "toStatus" = 'IN_ANALYSIS')
        -- Retain the complete, immutable status history of the original module.
        OR ("event" = 'STATUS_CHANGED' AND (
            ("fromStatus" = 'NEW' AND "toStatus" IN ('READ', 'IN_REVIEW', 'ARCHIVED'))
            OR ("fromStatus" = 'READ' AND "toStatus" IN ('IN_REVIEW', 'ARCHIVED'))
            OR ("fromStatus" = 'IN_REVIEW' AND "toStatus" = 'ARCHIVED')
            OR ("fromStatus" = 'ARCHIVED' AND "toStatus" = 'IN_REVIEW')
        ))
    );

CREATE TABLE "SuggestionAction" (
    "id" TEXT NOT NULL,
    "suggestionId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "responsible" TEXT,
    "dueDate" DATE,
    "expectedEvidence" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SuggestionAction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SuggestionAction_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "Suggestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "Suggestion_channel_createdAt_idx" ON "Suggestion"("channel", "createdAt");
CREATE INDEX "Suggestion_priority_createdAt_idx" ON "Suggestion"("priority", "createdAt");
CREATE INDEX "SuggestionAction_suggestionId_createdAt_idx" ON "SuggestionAction"("suggestionId", "createdAt");
COMMIT;
