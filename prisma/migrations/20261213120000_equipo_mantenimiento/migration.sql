-- Mantenimiento: el solicitante elige el equipo (catálogo de Magenta)
ALTER TABLE "service_categories" ADD COLUMN "requiresEquipment" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "service_requests" ADD COLUMN "equipmentTypeKey" TEXT;
ALTER TABLE "service_requests" ADD COLUMN "equipmentTypeName" TEXT;
ALTER TABLE "service_requests" ADD COLUMN "equipmentBrand" TEXT;
ALTER TABLE "service_requests" ADD COLUMN "equipmentModel" TEXT;
ALTER TABLE "service_requests" ADD COLUMN "equipmentLocation" TEXT;

UPDATE "service_categories" SET "requiresEquipment" = true WHERE "slug" IN ('mantenimiento', 'mantenimiento-general');
