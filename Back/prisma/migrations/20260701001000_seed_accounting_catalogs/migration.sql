-- Seed the accountant role required by HU-CONT-07.
INSERT INTO "Role" ("id", "name")
SELECT '70000000-0000-4000-8000-000000000001', 'ACCOUNTANT'::"RoleType"
WHERE NOT EXISTS (
  SELECT 1 FROM "Role" WHERE "name" = 'ACCOUNTANT'::"RoleType"
);

-- Initialize the document counters used by internal receipts and expense records.
INSERT INTO "AccountingSequence" (
  "id",
  "documentType",
  "series",
  "nextNumber",
  "isActive",
  "createdAt",
  "updatedAt"
)
VALUES
  (
    '70000000-0000-4000-8000-000000000002',
    'INCOME_RECEIPT',
    'B001',
    1,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    '70000000-0000-4000-8000-000000000003',
    'EXPENSE_RECORD',
    'E001',
    1,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("documentType", "series") DO NOTHING;
