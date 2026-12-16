-- CreateEnum
CREATE TYPE "InsightCategory" AS ENUM ('personal_growth', 'self_reflection', 'self_confidence', 'identity', 'life_purpose', 'discipline', 'habits', 'motivation', 'family', 'friendship', 'romance', 'marriage', 'loneliness', 'social_connection', 'conflict', 'communication', 'career', 'work', 'productivity', 'learning', 'education', 'creativity', 'ambition', 'financial_stability', 'mental_wellbeing', 'physical_health', 'sleep', 'exercise', 'stress_management', 'self_care', 'spirituality', 'gratitude', 'challenges', 'success', 'failure', 'change', 'uncertainty', 'decision_making', 'memories', 'future_planning');

-- CreateEnum
CREATE TYPE "InsightStatus" AS ENUM ('ACTIVE', 'RESOLVED');

-- CreateEnum
CREATE TYPE "GenerationStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'RETRYING');

-- CreateTable
CREATE TABLE "Insight" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "category" "InsightCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "status" "InsightStatus" NOT NULL DEFAULT 'ACTIVE',
    "confidence" DOUBLE PRECISION,
    "startCheckpoint" INTEGER NOT NULL,
    "endCheckpoint" INTEGER,
    "firstObservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastObservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Insight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsightEvidence" (
    "id" SERIAL NOT NULL,
    "insightId" INTEGER NOT NULL,
    "journalId" INTEGER NOT NULL,

    CONSTRAINT "InsightEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsightGenerationRun" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "triggerReason" TEXT NOT NULL,
    "inputCheckpoint" INTEGER NOT NULL,
    "outputCheckpoint" INTEGER,
    "status" "GenerationStatus" NOT NULL DEFAULT 'PENDING',
    "modelUsed" TEXT NOT NULL,
    "promptTokens" INTEGER,
    "completionTokens" INTEGER,
    "totalTokens" INTEGER,
    "estimatedCost" DECIMAL(10,6),
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsightGenerationRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Insight_userId_status_idx" ON "Insight"("userId", "status");

-- CreateIndex
CREATE INDEX "Insight_userId_category_idx" ON "Insight"("userId", "category");

-- CreateIndex
CREATE INDEX "Insight_userId_updatedAt_idx" ON "Insight"("userId", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "InsightEvidence_journalId_idx" ON "InsightEvidence"("journalId");

-- CreateIndex
CREATE INDEX "InsightEvidence_insightId_idx" ON "InsightEvidence"("insightId");

-- CreateIndex
CREATE UNIQUE INDEX "InsightEvidence_insightId_journalId_key" ON "InsightEvidence"("insightId", "journalId");

-- CreateIndex
CREATE INDEX "InsightGenerationRun_userId_createdAt_idx" ON "InsightGenerationRun"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "InsightGenerationRun_userId_status_idx" ON "InsightGenerationRun"("userId", "status");

-- AddForeignKey
ALTER TABLE "Insight" ADD CONSTRAINT "Insight_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsightEvidence" ADD CONSTRAINT "InsightEvidence_insightId_fkey" FOREIGN KEY ("insightId") REFERENCES "Insight"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsightEvidence" ADD CONSTRAINT "InsightEvidence_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "Journal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsightGenerationRun" ADD CONSTRAINT "InsightGenerationRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
