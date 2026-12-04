-- Shotra no tiene planes: todos los perfiles quedan en BASE y se quitan las
-- reglas de respaldo del plan PRO.
UPDATE "user_profiles" SET "plan" = 'BASE' WHERE "plan" <> 'BASE';
DELETE FROM "commission_rules" WHERE "planKey" = 'PRO';
