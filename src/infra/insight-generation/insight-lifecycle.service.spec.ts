import { GenerationStatus, InsightStatus } from 'generated/prisma/enums';
import { InsightDecisionAction } from 'src/core/enums/insight.enum';
import { InsightLifecycleService } from './insight-lifecycle.service';

describe('InsightLifecycleService', () => {
    const completion = {
        runId: 9,
        userId: 7,
        workerId: 'worker-1',
        inputCheckpoint: 10,
        outputCheckpoint: 20,
        contextVersion: 3,
        promptVersion: 'insight-generation-v1',
        modelUsed: 'test-model',
        durationMs: 400,
        validationErrors: [],
    };

    it('rejects persistence from a stale or expired worker', async () => {
        const tx = {
            insightGenerationRun: {
                findUnique: jest.fn().mockResolvedValue({
                    id: 9,
                    userId: 7,
                    status: GenerationStatus.PROCESSING,
                    workerId: 'new-worker',
                    leaseExpiresAt: new Date(Date.now() + 60_000),
                }),
            },
        };
        const prisma = {
            $transaction: jest.fn(
                async (
                    callback: (client: unknown) => unknown,
                    _options: unknown,
                ) => callback(tx),
            ),
        };
        const lifecycle =
            new InsightLifecycleService(prisma as any);

        await expect(
            lifecycle.processValidatedDecisions([], completion),
        ).rejects.toThrow(
            'STALE_OR_INVALID_GENERATION_WORKER',
        );
    });

    it('does not write insight records for RETAIN', async () => {
        const tx = {
            insightGenerationRun: {
                findUnique: jest.fn().mockResolvedValue({
                    id: 9,
                    userId: 7,
                    status: GenerationStatus.PROCESSING,
                    workerId: 'worker-1',
                    leaseExpiresAt: new Date(Date.now() + 60_000),
                }),
                updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            },
            insight: {
                findFirst: jest.fn().mockResolvedValue({ id: 30 }),
                update: jest.fn(),
            },
            insightEvidence: {
                deleteMany: jest.fn(),
                createMany: jest.fn(),
            },
            userInsightContext: {
                upsert: jest.fn(),
                findUnique: jest.fn().mockResolvedValue({
                    lastSuccessfulGenerationCheckpoint: 10,
                }),
            },
        };
        const prisma = {
            $transaction: jest.fn(
                async (
                    callback: (client: unknown) => unknown,
                    _options: unknown,
                ) => callback(tx),
            ),
        };
        const lifecycle =
            new InsightLifecycleService(prisma as any);

        await lifecycle.processValidatedDecisions(
            [
                {
                    action: InsightDecisionAction.Retain,
                    targetInsightId: 30,
                    category: 'habits' as any,
                    title: 'Existing habit insight',
                    description:
                        'The existing pattern remains supported.',
                    reasoning:
                        'No lifecycle change is required.',
                    confidence: 0.8,
                    evidence: {
                        supportingJournalIds: [],
                        contradictingJournalIds: [],
                    },
                },
            ],
            completion,
        );

        expect(tx.insightEvidence.deleteMany).not.toHaveBeenCalled();
        expect(tx.insightEvidence.createMany).not.toHaveBeenCalled();
        expect(tx.insight.update).not.toHaveBeenCalled();
    });

    it('merges an identical CREATE into an existing active insight', async () => {
        const tx = {
            insightGenerationRun: {
                findUnique: jest.fn().mockResolvedValue({
                    id: 9,
                    userId: 7,
                    status: GenerationStatus.PROCESSING,
                    workerId: 'worker-1',
                    leaseExpiresAt: new Date(Date.now() + 60_000),
                }),
                updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            },
            insight: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 30,
                    status: InsightStatus.ACTIVE,
                }),
                update: jest.fn().mockResolvedValue({ id: 30 }),
            },
            journal: {
                findMany: jest.fn().mockResolvedValue([
                    { id: 12 },
                    { id: 18 },
                ]),
            },
            insightEvidence: {
                deleteMany: jest.fn(),
                createMany: jest.fn(),
            },
            userInsightContext: {
                upsert: jest.fn(),
                findUnique: jest.fn().mockResolvedValue({
                    lastSuccessfulGenerationCheckpoint: 10,
                }),
            },
        };
        const prisma = {
            $transaction: jest.fn(
                async (
                    callback: (client: unknown) => unknown,
                    _options: unknown,
                ) => callback(tx),
            ),
        };
        const lifecycle =
            new InsightLifecycleService(prisma as any);

        await lifecycle.processValidatedDecisions(
            [
                {
                    action: InsightDecisionAction.Create,
                    targetInsightId: null,
                    category: 'habits' as any,
                    title: 'Improved sleep routine',
                    description:
                        'Journal evidence indicates a recurring improvement.',
                    reasoning:
                        'Several journal entries support this pattern.',
                    confidence: 0.84,
                    evidence: {
                        supportingJournalIds: [12, 18],
                        contradictingJournalIds: [],
                    },
                },
            ],
            completion,
        );

        expect(tx.insight.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 30 },
                data: expect.objectContaining({
                    status: InsightStatus.ACTIVE,
                }),
            }),
        );
        expect(tx.insightEvidence.createMany).toHaveBeenCalled();
    });
});
