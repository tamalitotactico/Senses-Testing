-- PostgreSQL must commit new enum values before constraints reference them.
BEGIN;
ALTER TYPE "SuggestionHistoryEvent" ADD VALUE IF NOT EXISTS 'ACTION_UPDATED';
COMMIT;

BEGIN;
ALTER TABLE "Suggestion" ADD COLUMN "isRecurrent" BOOLEAN;
ALTER TABLE "Suggestion" ADD CONSTRAINT "Suggestion_recurrence_type" CHECK (
  "isRecurrent" IS NULL OR "recordType" IN ('OBSERVATION', 'IMPROVEMENT_NEEDED')
);

-- Historical actions remain unmeasured; planned evidence is not actual evidence.
ALTER TABLE "SuggestionAction"
  ADD COLUMN "implementedAt" TIMESTAMPTZ(3),
  ADD COLUMN "implementationEvidence" TEXT,
  ADD COLUMN "resultScore" INTEGER,
  ADD CONSTRAINT "SuggestionAction_result_score" CHECK ("resultScore" IS NULL OR "resultScore" BETWEEN 1 AND 3),
  ADD CONSTRAINT "SuggestionAction_implementation" CHECK (
    ("implementedAt" IS NULL AND "implementationEvidence" IS NULL AND "resultScore" IS NULL)
    OR ("implementedAt" IS NOT NULL AND "implementationEvidence" IS NOT NULL
      AND length(btrim("implementationEvidence")) BETWEEN 1 AND 2000)
  );

ALTER TABLE "SuggestionStatusHistory" DROP CONSTRAINT "SuggestionStatusHistory_transition";
ALTER TABLE "SuggestionStatusHistory" ADD CONSTRAINT "SuggestionStatusHistory_transition" CHECK (
  ("event" = 'RECEIVED' AND "fromStatus" = 'NEW' AND "toStatus" = 'NEW')
  OR ("event" IN ('CLASSIFIED', 'STATUS_CHANGED')
    AND "fromStatus" IN ('NEW', 'IN_ANALYSIS', 'ACTION_PLANNED', 'FOLLOW_UP')
    AND "toStatus" IN ('NEW', 'IN_ANALYSIS', 'ACTION_PLANNED', 'FOLLOW_UP'))
  OR ("event" = 'ACTION_ADDED' AND (
    ("fromStatus" IN ('NEW', 'IN_ANALYSIS') AND "toStatus" = 'ACTION_PLANNED')
    OR ("fromStatus" IN ('ACTION_PLANNED', 'FOLLOW_UP') AND "fromStatus" = "toStatus")
  ))
  OR ("event" = 'ACTION_UPDATED' AND "fromStatus" = "toStatus"
    AND "fromStatus" IN ('NEW', 'IN_ANALYSIS', 'ACTION_PLANNED', 'FOLLOW_UP'))
  OR ("event" = 'CLOSED' AND "fromStatus" IN ('NEW', 'IN_ANALYSIS', 'ACTION_PLANNED', 'FOLLOW_UP') AND "toStatus" = 'CLOSED')
  OR ("event" = 'REOPENED' AND "fromStatus" = 'CLOSED' AND "toStatus" = 'IN_ANALYSIS')
  OR ("event" = 'STATUS_CHANGED' AND (
    ("fromStatus" = 'NEW' AND "toStatus" IN ('READ', 'IN_REVIEW', 'ARCHIVED'))
    OR ("fromStatus" = 'READ' AND "toStatus" IN ('IN_REVIEW', 'ARCHIVED'))
    OR ("fromStatus" = 'IN_REVIEW' AND "toStatus" = 'ARCHIVED')
    OR ("fromStatus" = 'ARCHIVED' AND "toStatus" = 'IN_REVIEW')
  ))
);
COMMIT;
