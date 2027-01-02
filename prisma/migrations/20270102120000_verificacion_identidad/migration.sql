-- Verificación de identidad de ofertantes (voluntaria, la revisa soporte).
ALTER TYPE "NotificationType" ADD VALUE 'IDENTITY_SUBMITTED';
ALTER TYPE "NotificationType" ADD VALUE 'IDENTITY_RESOLVED';

ALTER TABLE "user_profiles" ADD COLUMN "identityVerifiedAt" TIMESTAMP(3);

CREATE TABLE "identity_verifications" (
  "id" TEXT NOT NULL,
  "profileId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "fullName" TEXT,
  "consentVersion" TEXT NOT NULL,
  "consentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "consentIp" TEXT,
  "consentUserAgent" TEXT,
  "submittedAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "resolvedById" TEXT,
  "resolutionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "identity_verifications_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "identity_verifications_profileId_idx" ON "identity_verifications"("profileId");
CREATE INDEX "identity_verifications_status_idx" ON "identity_verifications"("status");
ALTER TABLE "identity_verifications" ADD CONSTRAINT "identity_verifications_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "identity_photos" (
  "id" TEXT NOT NULL,
  "verificationId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "mime" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  CONSTRAINT "identity_photos_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "identity_photos_verificationId_kind_key" ON "identity_photos"("verificationId", "kind");
ALTER TABLE "identity_photos" ADD CONSTRAINT "identity_photos_verificationId_fkey" FOREIGN KEY ("verificationId") REFERENCES "identity_verifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
