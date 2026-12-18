-- Fecha propuesta en la oferta y fecha acordada en el contrato
ALTER TABLE "proposals" ADD COLUMN "proposedAt" TIMESTAMP(3);
ALTER TABLE "service_contracts" ADD COLUMN "scheduledAt" TIMESTAMP(3);
