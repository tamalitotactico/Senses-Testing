BEGIN;

-- Match the old writer's lock order while moving its high-water mark.
LOCK TABLE "SuggestionSequence" IN ACCESS EXCLUSIVE MODE;
LOCK TABLE "Suggestion" IN ACCESS EXCLUSIVE MODE;

CREATE SEQUENCE "Suggestion_number_seq" AS INTEGER;
ALTER TABLE "Suggestion" ADD COLUMN "number" INTEGER;

-- Existing references, codes, timestamps and history remain unchanged.
WITH numbered AS (
    SELECT "id", row_number() OVER (ORDER BY "createdAt", "id") AS "number"
    FROM "Suggestion"
)
UPDATE "Suggestion" AS s
SET "number" = numbered."number"
FROM numbered
WHERE s."id" = numbered."id";

ALTER TABLE "Suggestion"
    ALTER COLUMN "number" SET NOT NULL,
    ALTER COLUMN "number" SET DEFAULT nextval('"Suggestion_number_seq"');
ALTER SEQUENCE "Suggestion_number_seq" OWNED BY "Suggestion"."number";
CREATE UNIQUE INDEX "Suggestion_number_key" ON "Suggestion"("number");

-- Start above every legacy suffix/counter to avoid reusing an existing code.
WITH watermark AS (
    SELECT GREATEST(
        COALESCE((SELECT MAX("number") FROM "Suggestion"), 0),
        COALESCE((SELECT MAX(substring("code" FROM '^[A-Z]+-[0-9]{4}-([0-9]+)$')::BIGINT) FROM "Suggestion"), 0),
        COALESCE((SELECT MAX("lastNumber") FROM "SuggestionSequence"), 0)
    ) AS value
)
SELECT setval('"Suggestion_number_seq"', GREATEST(value, 1), value > 0)
FROM watermark;

DROP TABLE "SuggestionSequence";
COMMIT;
