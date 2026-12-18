-- Cancelar un contrato antes de la entrega y avisar a Magenta
ALTER TYPE "NotificationType" ADD VALUE 'CONTRACT_CANCELLED';

ALTER TABLE "service_contracts"
  ADD COLUMN "magentaCancelSyncedAt" TIMESTAMP(3),
  ADD COLUMN "cancelledAt" TIMESTAMP(3),
  ADD COLUMN "cancelledById" TEXT,
  ADD COLUMN "cancelReason" TEXT;
