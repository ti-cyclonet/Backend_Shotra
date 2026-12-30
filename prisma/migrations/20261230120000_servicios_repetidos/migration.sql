-- Servicios repetidos (series) y recordatorio antes de cada servicio con fecha.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SERIES_CREATED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SERIES_UPDATED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SERVICE_REMINDER';

CREATE TYPE "SeriesFrequency" AS ENUM ('WEEKLY', 'BIWEEKLY', 'MONTHLY');
CREATE TYPE "SeriesStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ENDED');

CREATE TABLE "service_series" (
  "id" TEXT NOT NULL,
  "requesterId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "sourceContractId" TEXT NOT NULL,
  "frequency" "SeriesFrequency" NOT NULL,
  "firstAt" TIMESTAMP(3) NOT NULL,
  "nextIndex" INTEGER NOT NULL DEFAULT 0,
  "nextAt" TIMESTAMP(3) NOT NULL,
  "price" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'COP',
  "status" "SeriesStatus" NOT NULL DEFAULT 'ACTIVE',
  "activeFromIndex" INTEGER NOT NULL DEFAULT 0,
  "endedById" TEXT,
  "endedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "service_series_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "service_series_status_nextAt_idx" ON "service_series"("status", "nextAt");
CREATE INDEX "service_series_requesterId_idx" ON "service_series"("requesterId");
CREATE INDEX "service_series_providerId_idx" ON "service_series"("providerId");
-- Una sola serie viva por trabajo de origen, aunque se toque el botón dos veces
CREATE UNIQUE INDEX "service_series_source_alive_key" ON "service_series"("sourceContractId") WHERE "status" <> 'ENDED';
ALTER TABLE "service_series" ADD CONSTRAINT "service_series_requesterId_fkey"
  FOREIGN KEY ("requesterId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "service_series" ADD CONSTRAINT "service_series_providerId_fkey"
  FOREIGN KEY ("providerId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "service_series" ADD CONSTRAINT "service_series_sourceContractId_fkey"
  FOREIGN KEY ("sourceContractId") REFERENCES "service_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "service_requests" ADD COLUMN "seriesId" TEXT;
ALTER TABLE "service_requests" ADD COLUMN "seriesIndex" INTEGER;
CREATE INDEX "service_requests_seriesId_idx" ON "service_requests"("seriesId");
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_seriesId_fkey"
  FOREIGN KEY ("seriesId") REFERENCES "service_series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "service_contracts" ADD COLUMN "serviceRemindedAt" TIMESTAMP(3);
