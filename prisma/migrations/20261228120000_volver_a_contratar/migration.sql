-- Solicitud directa a un ofertante conocido y ofertantes favoritos.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'DIRECT_REQUEST';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'REQUEST_OPENED';

ALTER TABLE "service_requests"
  ADD COLUMN "invitedProviderId" TEXT,
  ADD COLUMN "invitedUntil" TIMESTAMP(3);
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_invitedProviderId_fkey"
  FOREIGN KEY ("invitedProviderId") REFERENCES "user_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "service_requests_invitedProviderId_idx" ON "service_requests"("invitedProviderId");

CREATE TABLE "favorite_providers" (
  "id" TEXT NOT NULL,
  "requesterId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "favorite_providers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "favorite_providers_requesterId_providerId_key" ON "favorite_providers"("requesterId", "providerId");
ALTER TABLE "favorite_providers" ADD CONSTRAINT "favorite_providers_requesterId_fkey"
  FOREIGN KEY ("requesterId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "favorite_providers" ADD CONSTRAINT "favorite_providers_providerId_fkey"
  FOREIGN KEY ("providerId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
