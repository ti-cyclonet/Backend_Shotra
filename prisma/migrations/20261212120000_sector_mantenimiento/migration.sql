-- Sector de mantenimiento (un solo punto, sin trayecto): los trabajos se
-- ejecutan en Magenta, la app de mantenimiento del ofertante.
INSERT INTO "service_categories" ("id", "name", "slug", "icon", "description", "parentId", "isActive", "order", "requiresRoute", "createdAt")
VALUES (md5(random()::text || clock_timestamp()::text)::uuid::text, 'Mantenimiento y reparaciones', 'mantenimiento', 'construct',
        'Mantenimiento y reparación de equipos e instalaciones', NULL, true, 10, false, now())
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "service_categories" ("id", "name", "slug", "icon", "description", "parentId", "isActive", "order", "requiresRoute", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text)::uuid::text, 'Mantenimiento general', 'mantenimiento-general', 'construct',
       'Mantenimiento preventivo y correctivo, reparaciones e instalaciones', p."id", true, 0, false, now()
  FROM "service_categories" p
 WHERE p."slug" = 'mantenimiento'
ON CONFLICT ("slug") DO NOTHING;
