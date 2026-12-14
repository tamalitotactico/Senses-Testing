-- PostgreSQL requires a newly added enum value to be committed before it can
-- be used by a row in a later migration.
INSERT INTO "Role" ("id", "name")
SELECT '70000000-0000-4000-8000-000000000006', 'HR'::"RoleType"
WHERE NOT EXISTS (
  SELECT 1 FROM "Role" WHERE "name" = 'HR'::"RoleType"
);
