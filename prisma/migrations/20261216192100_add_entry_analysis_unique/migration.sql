WITH ranked_duplicates AS (
    SELECT
        "id",
        ROW_NUMBER() OVER (
            PARTITION BY "journalId", "contentHash"
            ORDER BY "id" DESC
        ) AS duplicate_rank
    FROM "EntryAnalysis"
)
DELETE FROM "EntryAnalysis"
WHERE "id" IN (
    SELECT "id"
    FROM ranked_duplicates
    WHERE duplicate_rank > 1
);

CREATE UNIQUE INDEX "EntryAnalysis_journalId_contentHash_key"
ON "EntryAnalysis"("journalId", "contentHash");
