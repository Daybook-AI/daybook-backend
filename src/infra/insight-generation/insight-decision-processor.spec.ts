import { InsightDecisionProcessor } from './insight-decision-processor';
import { InsightDecisionAction } from 'src/core/enums/insight.enum';
import { GenerationStatus, InsightStatus } from 'generated/prisma/enums';

describe('InsightDecisionProcessor', () => {
    it('creates an insight and evidence in the same transaction', async () => {
        const insightCreate = jest.fn().mockResolvedValue({ id: 44 });
        const evidenceCreateMany = jest.fn().mockResolvedValue({});
        const runUpdate = jest.fn().mockResolvedValue({});
        const contextUpsert = jest.fn().mockResolvedValue({});
        const tx = {
            insight: { create: insightCreate },
            insightEvidence: { createMany: evidenceCreateMany },
            insightGenerationRun: { update: runUpdate },
            userInsightContext: { upsert: contextUpsert },
        };
        const prisma = {
            $transaction: jest.fn(
                async (callback: (client: unknown) => unknown) =>
                    callback(tx),
            ),
        };
        const processor =
            new InsightDecisionProcessor(prisma as any);

        await processor.processAndComplete(
            [
                {
                    action: InsightDecisionAction.Create,
                    targetInsightId: null,
                    category: 'habits' as any,
                    title: 'Improving sleep routines',
                    description:
                        'The journal evidence shows a recurring sleep routine.',
                    reasoning:
                        'Multiple entries describe the pattern consistently.',
                    confidence: 0.82,
                    evidence: {
                        supportingJournalIds: [12, 18],
                        contradictingJournalIds: [],
                    },
                },
            ],
            {
                runId: 9,
                userId: 7,
                inputCheckpoint: 0,
                outputCheckpoint: 20,
                contextVersion: 3,
                promptVersion: 'insight-generation-v1',
                modelUsed: 'test-model',
                promptTokens: 100,
                completionTokens: 50,
                durationMs: 400,
                validationErrors: [],
            },
        );

        expect(insightCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    userId: 7,
                    generationRunId: 9,
                    status: InsightStatus.ACTIVE,
                }),
            }),
        );
        expect(evidenceCreateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                data: [
                    { insightId: 44, journalId: 12 },
                    { insightId: 44, journalId: 18 },
                ],
            }),
        );
        expect(runUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    status: GenerationStatus.COMPLETED,
                    createCount: 1,
                }),
            }),
        );
        expect(contextUpsert).toHaveBeenCalled();
    });

    it('does not write the database for RETAIN decisions', async () => {
        const insightCreate = jest.fn();
        const insightUpdate = jest.fn();
        const evidenceCreateMany = jest.fn();
        const runUpdate = jest.fn().mockResolvedValue({});
        const contextUpsert = jest.fn().mockResolvedValue({});
        const tx = {
            insight: {
                create: insightCreate,
                update: insightUpdate,
            },
            insightEvidence: { createMany: evidenceCreateMany },
            insightGenerationRun: { update: runUpdate },
            userInsightContext: { upsert: contextUpsert },
        };
        const prisma = {
            $transaction: jest.fn(
                async (callback: (client: unknown) => unknown) =>
                    callback(tx),
            ),
        };
        const processor =
            new InsightDecisionProcessor(prisma as any);

        await processor.processAndComplete(
            [
                {
                    action: InsightDecisionAction.Retain,
                    targetInsightId: 30,
                    category: 'habits' as any,
                    title: 'Existing habit insight',
                    description:
                        'The existing habit pattern remains supported.',
                    reasoning:
                        'No meaningful lifecycle change is present.',
                    confidence: 0.75,
                    evidence: {
                        supportingJournalIds: [],
                        contradictingJournalIds: [],
                    },
                },
            ],
            {
                runId: 9,
                userId: 7,
                inputCheckpoint: 10,
                outputCheckpoint: 20,
                contextVersion: 3,
                promptVersion: 'insight-generation-v1',
                modelUsed: 'test-model',
                durationMs: 400,
                validationErrors: [],
            },
        );

        expect(insightCreate).not.toHaveBeenCalled();
        expect(insightUpdate).not.toHaveBeenCalled();
        expect(evidenceCreateMany).not.toHaveBeenCalled();
        expect(runUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    retainCount: 1,
                }),
            }),
        );
    });
});
