-- CreateTable
CREATE TABLE "UserInsightContext" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "context" JSONB NOT NULL,
    "pendingEntries" INTEGER NOT NULL DEFAULT 0,
    "totalAnalyzedEntries" INTEGER NOT NULL DEFAULT 0,
    "lastGeneratedAt" TIMESTAMP(3),
    "lastAggregatedVersion" INTEGER NOT NULL DEFAULT 0,
    "lastGenerationCheckpoint" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserInsightContext_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserInsightContext_userId_key" ON "UserInsightContext"("userId");

-- AddForeignKey
ALTER TABLE "UserInsightContext" ADD CONSTRAINT "UserInsightContext_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
