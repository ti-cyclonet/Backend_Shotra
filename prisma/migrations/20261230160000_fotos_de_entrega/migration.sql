-- Fotos y nota del ofertante al marcar un servicio como entregado.
ALTER TABLE "service_contracts" ADD COLUMN "deliveryNote" TEXT;

CREATE TABLE "delivery_photos" (
  "id" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "delivery_photos_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "delivery_photos_contractId_idx" ON "delivery_photos"("contractId");
ALTER TABLE "delivery_photos" ADD CONSTRAINT "delivery_photos_contractId_fkey"
  FOREIGN KEY ("contractId") REFERENCES "service_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
