ALTER TABLE "UserInsightContext"
ADD COLUMN "lastAggregatedAt" TIMESTAMP(3),
ADD COLUMN "lastSuccessfulGenerationAt" TIMESTAMP(3),
ADD COLUMN "lastSuccessfulGenerationCheckpoint" INTEGER NOT NULL DEFAULT 0;

UPDATE "UserInsightContext"
SET "lastAggregatedAt" = "lastGeneratedAt"
WHERE "lastGeneratedAt" IS NOT NULL;

UPDATE "UserInsightContext" AS context
SET
    "lastSuccessfulGenerationAt" = run."completedAt",
    "lastSuccessfulGenerationCheckpoint" = COALESCE(run."outputCheckpoint", 0)
FROM "InsightGenerationRun" AS run
WHERE run."id" = (
    SELECT completed."id"
    FROM "InsightGenerationRun" AS completed
    WHERE completed."userId" = context."userId"
      AND completed."status" = 'COMPLETED'
    ORDER BY completed."completedAt" DESC NULLS LAST, completed."id" DESC
    LIMIT 1
);

ALTER TABLE "InsightGenerationRun"
ADD COLUMN "idempotencyKey" TEXT,
ADD COLUMN "leaseExpiresAt" TIMESTAMP(3),
ADD COLUMN "workerId" TEXT,
ALTER COLUMN "modelUsed" DROP NOT NULL;

CREATE UNIQUE INDEX "InsightGenerationRun_idempotencyKey_key"
ON "InsightGenerationRun"("idempotencyKey");

CREATE INDEX "InsightGenerationRun_leaseExpiresAt_idx"
ON "InsightGenerationRun"("leaseExpiresAt");

CREATE UNIQUE INDEX "InsightGenerationRun_one_active_per_user"
ON "InsightGenerationRun"("userId")
WHERE "status" IN ('PENDING', 'PROCESSING', 'RETRYING');

ALTER TABLE "Insight"
ADD COLUMN "generationRunId" INTEGER;

CREATE INDEX "Insight_generationRunId_idx"
ON "Insight"("generationRunId");

ALTER TABLE "Insight"
ADD CONSTRAINT "Insight_generationRunId_fkey"
FOREIGN KEY ("generationRunId")
REFERENCES "InsightGenerationRun"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
