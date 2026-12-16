ALTER TABLE "Insight"
ADD COLUMN "logicalKey" TEXT;

CREATE INDEX "Insight_userId_status_logicalKey_idx"
ON "Insight"("userId", "status", "logicalKey");

UPDATE "Insight"
SET "logicalKey" =
    lower("category"::text) || ':' ||
    regexp_replace(
        regexp_replace(lower(trim("title")), '[^a-z0-9]+', '-', 'g'),
        '(^-|-$)',
        '',
        'g'
    );

CREATE UNIQUE INDEX "Insight_one_active_logical_key_per_user"
ON "Insight"("userId", "logicalKey")
WHERE "status" = 'ACTIVE' AND "logicalKey" IS NOT NULL;

CREATE TYPE "InsightRunFailureKind" AS ENUM ('RETRYABLE', 'PERMANENT');

ALTER TABLE "InsightGenerationRun"
ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN "nextRetryAt" TIMESTAMP(3),
ADD COLUMN "failureKind" "InsightRunFailureKind";
