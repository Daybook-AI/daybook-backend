import { GenerationStatus } from 'generated/prisma/enums';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { InsightContextService } from './insight-context.service';
import { InsightDecisionProcessor } from './insight-decision-processor';
import { InsightGenerationService } from './insight-generation.service';
import { InsightLifecycleService } from './insight-lifecycle.service';
import { InsightResponseValidator } from './insight-response-validator';

describe('Insight generation retries', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    function fixture() {
        const run = {
            id: 9,
            userId: 7,
            inputCheckpoint: 12,
            status: GenerationStatus.PENDING as GenerationStatus,
            attemptCount: 1,
            maxAttempts: 2,
            nextRetryAt: null as Date | null,
            workerId: null as string | null,
        };
        // Keep one shared row so competing scans can see the same snapshot
        // but conditional writes see the latest status and worker.
        const insightGenerationRun = {
            findUnique: jest.fn(async () => ({ ...run })),
            findMany: jest.fn(async ({ where }) => {
                const ready = where.OR.some(filter =>
                    filter.status === run.status &&
                    (filter.nextRetryAt
                        ? run.nextRetryAt && run.nextRetryAt <= filter.nextRetryAt.lte
                        : run.attemptCount > filter.attemptCount.gt),
                );
                return ready ? [{ ...run }] : [];
            }),
            update: jest.fn(async ({ data }) => Object.assign(run, data)),
            updateMany: jest.fn(async ({ where, data }) => {
                if (where.id !== run.id || where.userId !== run.userId ||
                    where.status !== run.status ||
                    (where.workerId && where.workerId !== run.workerId) ||
                    (where.attemptCount && where.attemptCount !== run.attemptCount) ||
                    (where.nextRetryAt && (!run.nextRetryAt || run.nextRetryAt > where.nextRetryAt.lte))) {
                    return { count: 0 };
                }
                const { attemptCount, ...changes } = data;
                Object.assign(run, changes);
                if (attemptCount) run.attemptCount += attemptCount.increment;
                return { count: 1 };
            }),
        };
        const userInsightContext = {
            findUnique: jest.fn().mockResolvedValue(null),
            upsert: jest.fn(),
        };
        const database = {
            insightGenerationRun,
            userInsightContext,
            $transaction: jest.fn(callback => callback(database)),
        };
        const prisma = database as unknown as PrismaService;
        const prepare = jest.fn().mockResolvedValue({
            evidence: [],
            previousInsights: [],
            contextVersion: 3,
            latestAnalysisCheckpoint: 23,
        });
        const generate = jest.fn().mockResolvedValue({
            content: '{"decisions":[]}',
            model: 'test-model',
        });
        const worker = () => new InsightGenerationService(
            prisma,
            { prepare } as unknown as InsightContextService,
            new InsightResponseValidator(prisma),
            new InsightDecisionProcessor(new InsightLifecycleService(prisma)),
            { generate },
        );
        return { service: worker(), worker, run, prepare, generate, userInsightContext, insightGenerationRun };
    }

    it('resumes a transient failure on the timer and completes the original run without new analysis', async () => {
        const { service, run, prepare, userInsightContext, insightGenerationRun } = fixture();
        prepare.mockRejectedValueOnce(new Error('temporary outage'));
        await service.processReservedRun(9, 7, 12);
        expect(run).toMatchObject({
            status: GenerationStatus.RETRYING,
            nextRetryAt: new Date(Date.now() + 2_000),
            attemptCount: 1,
        });
        await service.processDueRetries();
        expect(prepare).toHaveBeenCalledTimes(1);

        service.onApplicationBootstrap();
        await jest.advanceTimersByTimeAsync(5_000);
        expect(prepare).toHaveBeenNthCalledWith(2, 7, 12);
        expect(run).toMatchObject({
            id: 9,
            status: GenerationStatus.COMPLETED,
            attemptCount: 2,
            outputCheckpoint: 23,
            nextRetryAt: null,
            errorMessage: null,
            failureKind: null,
            leaseExpiresAt: null,
        });
        expect(userInsightContext.upsert).toHaveBeenCalledWith(expect.objectContaining({
            where: { userId: 7 },
            update: expect.objectContaining({ lastSuccessfulGenerationCheckpoint: 23 }),
        }));
        service.onModuleDestroy();
        await jest.advanceTimersByTimeAsync(5_000);
        expect(insightGenerationRun.findMany).toHaveBeenCalledTimes(2);
    });

    it('resumes an already requeued retry once across competing workers', async () => {
        const { service, worker, run, prepare, generate } = fixture();
        run.attemptCount = 2;
        await Promise.all([service.processDueRetries(), worker().processDueRetries()]);
        expect(prepare).toHaveBeenCalledTimes(1);
        expect(generate).toHaveBeenCalledTimes(1);
        expect(run.status).toBe(GenerationStatus.COMPLETED);
        expect(run.attemptCount).toBe(2);
    });

    it('leaves fresh reservations alone and stops when the final attempt fails', async () => {
        const { service, worker, run, prepare, userInsightContext } = fixture();
        await service.processDueRetries();
        expect(prepare).not.toHaveBeenCalled();
        prepare.mockRejectedValue(new Error('temporary outage'));
        await service.processReservedRun(9, 7, 12);
        await jest.advanceTimersByTimeAsync(2_000);
        await Promise.all([service.processDueRetries(), worker().processDueRetries()]);
        await service.processDueRetries();
        expect(prepare).toHaveBeenCalledTimes(2);
        expect(run).toMatchObject({
            status: GenerationStatus.FAILED,
            attemptCount: 2,
            nextRetryAt: null,
        });
        expect(userInsightContext.upsert).not.toHaveBeenCalled();
    });
});
