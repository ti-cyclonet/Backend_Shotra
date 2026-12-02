-- Sin paquete gratuito: el plan sin paquete se llama BASE (antes FREE).
ALTER TABLE "user_profiles" ALTER COLUMN "plan" SET DEFAULT 'BASE';
UPDATE "user_profiles" SET "plan" = 'BASE' WHERE "plan" = 'FREE';
UPDATE "commission_rules" SET "planKey" = 'BASE' WHERE "planKey" = 'FREE';
