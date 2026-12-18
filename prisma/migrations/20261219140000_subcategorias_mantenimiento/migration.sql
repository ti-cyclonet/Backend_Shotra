-- Subcategorías de mantenimiento, cada una con los equipos de Magenta que aplican
ALTER TABLE "service_categories" ADD COLUMN "equipmentTypeKeys" TEXT[] DEFAULT ARRAY[]::TEXT[];

INSERT INTO "service_categories" ("id", "name", "slug", "icon", "description", "parentId", "isActive", "order", "requiresRoute", "requiresEquipment", "equipmentTypeKeys", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text)::uuid::text, 'Aires acondicionados y refrigeración', 'mantenimiento-aires', 'snow', 'Instalación, limpieza, carga de gas y reparación de aires y neveras', p."id", true, 1, false, true, ARRAY['aire-acondicionado']::TEXT[], now()
  FROM "service_categories" p
 WHERE p."slug" = 'mantenimiento'
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "service_categories" ("id", "name", "slug", "icon", "description", "parentId", "isActive", "order", "requiresRoute", "requiresEquipment", "equipmentTypeKeys", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text)::uuid::text, 'Ascensores y puertas eléctricas', 'mantenimiento-ascensores', 'business', 'Mantenimiento de ascensores, portones y puertas automáticas', p."id", true, 2, false, true, ARRAY['ascensor', 'puerta-electrica']::TEXT[], now()
  FROM "service_categories" p
 WHERE p."slug" = 'mantenimiento'
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "service_categories" ("id", "name", "slug", "icon", "description", "parentId", "isActive", "order", "requiresRoute", "requiresEquipment", "equipmentTypeKeys", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text)::uuid::text, 'Bombas y compresores', 'mantenimiento-bombas', 'water', 'Bombas de agua, hidroneumáticos y compresores de aire', p."id", true, 3, false, true, ARRAY['bomba-agua', 'compresor-aire']::TEXT[], now()
  FROM "service_categories" p
 WHERE p."slug" = 'mantenimiento'
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "service_categories" ("id", "name", "slug", "icon", "description", "parentId", "isActive", "order", "requiresRoute", "requiresEquipment", "equipmentTypeKeys", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text)::uuid::text, 'Computadores y cámaras de seguridad', 'mantenimiento-computo', 'desktop', 'Mantenimiento de computadores, redes y CCTV', p."id", true, 4, false, true, ARRAY['computador', 'cctv']::TEXT[], now()
  FROM "service_categories" p
 WHERE p."slug" = 'mantenimiento'
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "service_categories" ("id", "name", "slug", "icon", "description", "parentId", "isActive", "order", "requiresRoute", "requiresEquipment", "equipmentTypeKeys", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text)::uuid::text, 'Vehículos', 'mantenimiento-vehiculos', 'car', 'Mantenimiento preventivo y reparaciones de vehículos', p."id", true, 5, false, true, ARRAY['vehiculo']::TEXT[], now()
  FROM "service_categories" p
 WHERE p."slug" = 'mantenimiento'
ON CONFLICT ("slug") DO NOTHING;

-- Mantenimiento general queda al final, para todo lo demás.
UPDATE "service_categories" SET "order" = 9 WHERE "slug" = 'mantenimiento-general';
