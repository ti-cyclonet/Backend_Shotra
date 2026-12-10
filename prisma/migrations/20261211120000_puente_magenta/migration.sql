-- Puente con Magenta: aviso del contrato y enlace del informe de la entrega
ALTER TABLE "service_contracts" ADD COLUMN "magentaNotifiedAt" TIMESTAMP(3);
ALTER TABLE "service_contracts" ADD COLUMN "magentaWorkOrderCode" TEXT;
ALTER TABLE "service_contracts" ADD COLUMN "deliveryReportUrl" TEXT;
