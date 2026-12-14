CREATE TYPE "SuggestionRecordType" AS ENUM ('SUGGESTION', 'OBSERVATION', 'RECOGNITION', 'IMPROVEMENT_NEEDED');
CREATE TYPE "SuggestionArea" AS ENUM ('PSYCHOLOGICAL_CARE', 'ADMISSION', 'HUMAN_RESOURCES', 'INFRASTRUCTURE', 'ORGANIZATION', 'OTHER');
CREATE TYPE "SuggestionCategory" AS ENUM ('WORK_ENVIRONMENT', 'PROCESSES', 'INFRASTRUCTURE', 'OTHER');
CREATE TYPE "SuggestionImportance" AS ENUM ('LOW', 'MEDIUM', 'HIGH');
CREATE TYPE "SuggestionRespondentType" AS ENUM ('PSYCHOLOGIST', 'ADMINISTRATIVE_STAFF');
CREATE TYPE "SuggestionStatus" AS ENUM ('NEW', 'READ', 'IN_REVIEW', 'ARCHIVED');

CREATE TABLE "Suggestion" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "recordType" "SuggestionRecordType" NOT NULL,
    "area" "SuggestionArea" NOT NULL,
    "category" "SuggestionCategory" NOT NULL,
    "message" TEXT NOT NULL,
    "improvementProposal" TEXT,
    "perceivedImportance" "SuggestionImportance" NOT NULL,
    "respondentType" "SuggestionRespondentType" NOT NULL,
    "isAnonymous" BOOLEAN NOT NULL,
    "contactConsent" BOOLEAN NOT NULL,
    "contactName" TEXT,
    "contactPhone" VARCHAR(16),
    "contactConsentAt" TIMESTAMPTZ(3),
    "authorId" TEXT,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'NEW',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "Suggestion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Suggestion_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "Suggestion_author_anonymity" CHECK (
        ("isAnonymous" AND "authorId" IS NULL AND NOT "contactConsent")
        OR (NOT "isAnonymous" AND "authorId" IS NOT NULL)
    ),
    CONSTRAINT "Suggestion_contact_consent" CHECK (
        (NOT "contactConsent" AND "contactName" IS NULL AND "contactPhone" IS NULL AND "contactConsentAt" IS NULL)
        OR ("contactConsent" AND NOT "isAnonymous" AND "contactName" IS NOT NULL
            AND "contactPhone" IS NOT NULL AND "contactPhone" ~ '^\+[1-9][0-9]{1,14}$'
            AND "contactConsentAt" IS NOT NULL)
    )
);

CREATE TABLE "SuggestionStatusHistory" (
    "id" TEXT NOT NULL,
    "suggestionId" TEXT NOT NULL,
    "fromStatus" "SuggestionStatus" NOT NULL,
    "toStatus" "SuggestionStatus" NOT NULL,
    "version" INTEGER NOT NULL,
    "changedById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SuggestionStatusHistory_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SuggestionStatusHistory_version_positive" CHECK ("version" >= 2),
    CONSTRAINT "SuggestionStatusHistory_transition" CHECK (
        ("fromStatus" = 'NEW' AND "toStatus" IN ('READ', 'IN_REVIEW', 'ARCHIVED'))
        OR ("fromStatus" = 'READ' AND "toStatus" IN ('IN_REVIEW', 'ARCHIVED'))
        OR ("fromStatus" = 'IN_REVIEW' AND "toStatus" = 'ARCHIVED')
        OR ("fromStatus" = 'ARCHIVED' AND "toStatus" = 'IN_REVIEW')
    )
);

CREATE TABLE "SuggestionSequence" (
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL,
    CONSTRAINT "SuggestionSequence_pkey" PRIMARY KEY ("year"),
    CONSTRAINT "SuggestionSequence_number_positive" CHECK ("lastNumber" >= 1)
);

CREATE UNIQUE INDEX "Suggestion_code_key" ON "Suggestion"("code");
CREATE INDEX "Suggestion_createdAt_id_idx" ON "Suggestion"("createdAt", "id");
CREATE INDEX "Suggestion_status_createdAt_idx" ON "Suggestion"("status", "createdAt");
CREATE INDEX "Suggestion_recordType_createdAt_idx" ON "Suggestion"("recordType", "createdAt");
CREATE INDEX "Suggestion_area_createdAt_idx" ON "Suggestion"("area", "createdAt");
CREATE INDEX "Suggestion_category_createdAt_idx" ON "Suggestion"("category", "createdAt");
CREATE INDEX "Suggestion_perceivedImportance_createdAt_idx" ON "Suggestion"("perceivedImportance", "createdAt");
CREATE INDEX "Suggestion_authorId_idx" ON "Suggestion"("authorId");
CREATE UNIQUE INDEX "SuggestionStatusHistory_suggestionId_version_key" ON "SuggestionStatusHistory"("suggestionId", "version");
CREATE INDEX "SuggestionStatusHistory_changedById_idx" ON "SuggestionStatusHistory"("changedById");

ALTER TABLE "Suggestion" ADD CONSTRAINT "Suggestion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SuggestionStatusHistory" ADD CONSTRAINT "SuggestionStatusHistory_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "Suggestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SuggestionStatusHistory" ADD CONSTRAINT "SuggestionStatusHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
