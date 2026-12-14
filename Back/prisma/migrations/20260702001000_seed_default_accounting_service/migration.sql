-- Keep a new or migrated installation immediately usable for appointment billing.
INSERT INTO "AccountingService" (
  "id",
  "code",
  "name",
  "description",
  "defaultPrice",
  "isActive",
  "createdAt",
  "updatedAt"
)
VALUES (
  '70000000-0000-4000-8000-000000000004',
  'PSYCHOLOGICAL_SESSION',
  'Sesión psicológica',
  'Servicio base para la atención psicológica',
  100.00,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO NOTHING;
