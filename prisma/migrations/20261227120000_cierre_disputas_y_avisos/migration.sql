-- Avisos de solicitudes nuevas, cierre automático y reporte de problemas
ALTER TYPE "NotificationType" ADD VALUE 'NEW_REQUEST';
ALTER TYPE "NotificationType" ADD VALUE 'CONFIRM_REMINDER';
ALTER TYPE "NotificationType" ADD VALUE 'CONTRACT_DISPUTED';
ALTER TYPE "NotificationType" ADD VALUE 'DISPUTE_RESOLVED';

ALTER TABLE "service_requests" ADD COLUMN "alertedProviders" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "service_contracts"
  ADD COLUMN "confirmationDueAt" TIMESTAMP(3),
  ADD COLUMN "confirmationReminders" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "autoConfirmedAt" TIMESTAMP(3);

CREATE INDEX "service_contracts_status_confirmationDueAt_idx" ON "service_contracts"("status", "confirmationDueAt");

CREATE TABLE "contract_disputes" (
  "id" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "openedById" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "resolution" TEXT,
  "resolutionNote" TEXT,
  "resolvedById" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contract_disputes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "contract_disputes_contractId_idx" ON "contract_disputes"("contractId");
CREATE INDEX "contract_disputes_resolvedAt_idx" ON "contract_disputes"("resolvedAt");
ALTER TABLE "contract_disputes" ADD CONSTRAINT "contract_disputes_contractId_fkey"
  FOREIGN KEY ("contractId") REFERENCES "service_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
