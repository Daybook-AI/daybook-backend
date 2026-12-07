-- CreateTable
CREATE TABLE "UserMemoryProfile" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "facts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "compressed" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserMemoryProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserMemoryProfile_userId_key" ON "UserMemoryProfile"("userId");

-- AddForeignKey
ALTER TABLE "UserMemoryProfile" ADD CONSTRAINT "UserMemoryProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
