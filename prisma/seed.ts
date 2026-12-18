import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding SHOTRA database...');

  // ═══════ CATEGORÍAS DE SERVICIO — Sector DELIVERY ═══════
  // Empezamos solo con delivery; se escala después a demanda.
  // requiresRoute: true en todo el sector Delivery — son servicios de
  // trayecto (recogida → entrega), así que el cliente debe mostrar el mapa
  // de ruta. Sectores futuros (ej. reparaciones a domicilio) lo dejarán en
  // false (default): un solo punto, sin mapa de ruta.
  const deliveryCategories = [
    {
      name: 'Delivery',
      slug: 'delivery',
      icon: 'truck',
      description: 'Servicios de entrega, domicilios y transporte de paquetes',
      requiresRoute: true,
      children: [
        { name: 'Domicilios de comida', slug: 'food-delivery', icon: 'utensils', description: 'Entrega de alimentos y restaurantes', requiresRoute: true },
        { name: 'Paquetería express', slug: 'express-packages', icon: 'package', description: 'Envío rápido de paquetes pequeños dentro de la ciudad', requiresRoute: true },
        { name: 'Mensajería', slug: 'messenger', icon: 'mail', description: 'Entrega de documentos, sobres y correspondencia', requiresRoute: true },
        { name: 'Compras y mandados', slug: 'errands', icon: 'shopping-bag', description: 'Hacer compras por ti y entregártelas', requiresRoute: true },
        { name: 'Mudanzas pequeñas', slug: 'small-moves', icon: 'box', description: 'Transporte de objetos medianos y mudanzas de pocas piezas', requiresRoute: true },
        { name: 'Transporte de mascotas', slug: 'pet-transport', icon: 'paw', description: 'Traslado seguro de mascotas a veterinario, guardería, etc.', requiresRoute: true },
        { name: 'Entrega de mercado', slug: 'grocery-delivery', icon: 'shopping-cart', description: 'Entrega de mercado y supermercado a domicilio', requiresRoute: true },
        { name: 'Recogida y entrega de prendas', slug: 'laundry-delivery', icon: 'shirt', description: 'Recoger y entregar ropa de lavandería/tintorería', requiresRoute: true },
      ],
    },
    // Sector de mantenimiento: un solo punto (sin trayecto). Los trabajos se
    // ejecutan en Magenta (app de mantenimiento del ofertante).
    {
      name: 'Mantenimiento y reparaciones',
      slug: 'mantenimiento',
      icon: 'construct',
      description: 'Mantenimiento y reparación de equipos e instalaciones',
      requiresRoute: false,
      requiresEquipment: true,
      order: 10,
      children: [
        { name: 'Aires acondicionados y refrigeración', slug: 'mantenimiento-aires', icon: 'snow', description: 'Instalación, limpieza, carga de gas y reparación de aires y neveras', requiresRoute: false, requiresEquipment: true, equipmentTypeKeys: ['aire-acondicionado'], order: 1 },
        { name: 'Ascensores y puertas eléctricas', slug: 'mantenimiento-ascensores', icon: 'business', description: 'Mantenimiento de ascensores, portones y puertas automáticas', requiresRoute: false, requiresEquipment: true, equipmentTypeKeys: ['ascensor', 'puerta-electrica'], order: 2 },
        { name: 'Bombas y compresores', slug: 'mantenimiento-bombas', icon: 'water', description: 'Bombas de agua, hidroneumáticos y compresores de aire', requiresRoute: false, requiresEquipment: true, equipmentTypeKeys: ['bomba-agua', 'compresor-aire'], order: 3 },
        { name: 'Computadores y cámaras de seguridad', slug: 'mantenimiento-computo', icon: 'desktop', description: 'Mantenimiento de computadores, redes y CCTV', requiresRoute: false, requiresEquipment: true, equipmentTypeKeys: ['computador', 'cctv'], order: 4 },
        { name: 'Vehículos', slug: 'mantenimiento-vehiculos', icon: 'car', description: 'Mantenimiento preventivo y reparaciones de vehículos', requiresRoute: false, requiresEquipment: true, equipmentTypeKeys: ['vehiculo'], order: 5 },
        { name: 'Mantenimiento general', slug: 'mantenimiento-general', icon: 'construct', description: 'Mantenimiento preventivo y correctivo, reparaciones e instalaciones', requiresRoute: false, requiresEquipment: true, order: 9 },
      ],
    },
  ];

  for (const parent of deliveryCategories) {
    const { children, ...parentData } = parent;

    // Crear o actualizar categoría padre
    const savedParent = await prisma.serviceCategory.upsert({
      where: { slug: parentData.slug },
      update: { ...parentData },
      create: { ...parentData },
    });
    console.log(`  ✅ Categoría padre: ${savedParent.name} (${savedParent.id})`);

    // Crear subcategorías
    for (const child of children) {
      const savedChild = await prisma.serviceCategory.upsert({
        where: { slug: child.slug },
        update: { ...child, parentId: savedParent.id },
        create: { ...child, parentId: savedParent.id },
      });
      console.log(`     └─ ${savedChild.name}`);
    }
  }

  // ═══════ REGLAS DE COMISIÓN ═══════
  // Respaldo local si Authoriza no responde. Sin planes: una sola tasa (10%), rango 0..∞,
  // sin minFee (0) y tope maxFee $50.000 por contrato.
  // Para escalar a rangos por monto, agregar más filas con min/maxAmount.
  const commissionRules = [
    { planKey: 'BASE', minAmount: 0, maxAmount: null, ratePercent: 10, minFee: 0, maxFee: 50000, priority: 0 },
  ];

  for (const rule of commissionRules) {
    // Idempotente: buscar por planKey + rango base
    const existing = await prisma.commissionRule.findFirst({
      where: { planKey: rule.planKey, minAmount: rule.minAmount, maxAmount: rule.maxAmount },
    });
    if (!existing) {
      await prisma.commissionRule.create({ data: rule });
      console.log(`  ✅ Regla de comisión: ${rule.planKey} ${rule.ratePercent}% (maxFee ${rule.maxFee})`);
    } else {
      await prisma.commissionRule.update({
        where: { id: existing.id },
        data: { ratePercent: rule.ratePercent, minFee: rule.minFee, maxFee: rule.maxFee, active: true },
      });
      console.log(`  ⚠️ Regla de comisión ${rule.planKey} ya existe, actualizada`);
    }
  }

  console.log('\n✅ Seed completado');
}

main()
  .catch((e) => {
    console.error('❌ Error en seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
