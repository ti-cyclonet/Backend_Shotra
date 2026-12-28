-- Preguntas de los ofertantes antes de ofertar.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'NEW_QUESTION';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'QUESTION_ANSWERED';

CREATE TABLE "request_questions" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "askerId" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "answer" TEXT,
  "answeredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "request_questions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "request_questions_requestId_idx" ON "request_questions"("requestId");
CREATE INDEX "request_questions_askerId_idx" ON "request_questions"("askerId");
ALTER TABLE "request_questions" ADD CONSTRAINT "request_questions_requestId_fkey"
  FOREIGN KEY ("requestId") REFERENCES "service_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "request_questions" ADD CONSTRAINT "request_questions_askerId_fkey"
  FOREIGN KEY ("askerId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
