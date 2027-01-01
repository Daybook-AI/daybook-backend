import { InsightMilestoneService } from './insight-milestone.service';
import {
    InsightEligibilityReason,
    InsightEligibilityStatus,
    InsightGenerationReservationReason,
    InsightGenerationTriggerReason,
} from 'src/core/enums/insight.enum';
import { GenerationStatus } from 'generated/prisma/enums';

describe('InsightMilestoneService', () => {
    const createRepository = (overrides: Record<string, unknown> = {}) =>
        ({
            recoverExpiredRuns: jest.fn().mockResolvedValue(0),
            findActiveGeneration: jest.fn().mockResolvedValue(null),
            findLatestCompletedGeneration: jest.fn().mockResolvedValue(null),
            getMilestoneMetrics: jest.fn().mockResolvedValue({
                earliestJournalAt: new Date(
                    Date.now() - 8 * 24 * 60 * 60 * 1000,
                ),
                elapsedJournalingDays: 8,
                distinctJournalingDays: 4,
                distinctNewJournalingDays: 4,
                latestAnalysisCheckpoint: 20,
                initialAnalysisCount: 10,
                newAnalysisCount: 10,
                initialAnalyses: [
                    {
                        themes: ['work', 'growth'],
                        emotionalTone: ['calm'],
                        suggestedActions: [],
                    },
                ],
                currentAnalyses: [
                    {
                        themes: ['work', 'health'],
                        emotionalTone: ['calm'],
                        suggestedActions: ['exercise'],
                    },
                ],
                previousAnalyses: [
                    {
                        themes: ['work'],
                        emotionalTone: ['focused'],
                        suggestedActions: ['plan'],
                    },
                ],
            }),
            reserveGeneration: jest.fn().mockResolvedValue({
                reserved: true,
                runId: 42,
                reasonCode: InsightGenerationReservationReason.Reserved,
            }),
            ...overrides,
        }) as any;

    it('returns initial eligibility only after the initial thresholds are met', async () => {
        const repository = createRepository();
        const service = new InsightMilestoneService(repository);

        const result = await service.evaluateEligibility(
            7,
            InsightGenerationTriggerReason.EntryAnalysisCompleted,
        );

        expect(result.status).toBe(InsightEligibilityStatus.Eligible);
        expect(result.reasonCode).toBe(InsightEligibilityReason.InitialThresholdMet);
        expect(result.snapshot.latestAnalysisCheckpoint).toBe(20);
    });

    it('does not count a failed generation as a successful baseline', async () => {
        const failedRun = {
            id: 99,
            status: GenerationStatus.FAILED,
            completedAt: new Date(),
            outputCheckpoint: 200,
        };
        const repository = createRepository({
            findLatestCompletedGeneration: jest
                .fn()
                .mockResolvedValue(null),
        });
        const service = new InsightMilestoneService(repository);

        await service.evaluateEligibility(
            7,
            InsightGenerationTriggerReason.EntryAnalysisCompleted,
        );

        expect(failedRun.status).toBe(GenerationStatus.FAILED);
        expect(repository.findLatestCompletedGeneration).toHaveBeenCalledWith(
            7,
        );
    });

    it('returns not eligible for insufficient initial entries', async () => {
        const repository = createRepository({
            getMilestoneMetrics: jest.fn().mockResolvedValue({
                earliestJournalAt: new Date(
                    Date.now() - 30 * 24 * 60 * 60 * 1000,
                ),
                elapsedJournalingDays: 30,
                distinctJournalingDays: 10,
                distinctNewJournalingDays: 10,
                latestAnalysisCheckpoint: 5,
                initialAnalysisCount: 5,
                newAnalysisCount: 5,
                initialAnalyses: [],
                currentAnalyses: [],
                previousAnalyses: [],
            }),
        });
        const service = new InsightMilestoneService(repository);

        const result = await service.evaluateEligibility(
            7,
            InsightGenerationTriggerReason.EntryAnalysisCompleted,
        );

        expect(result.eligible).toBe(false);
        expect(result.reasonCode).toBe(
            InsightEligibilityReason.InitialEntriesInsufficient,
        );
    });

    it('keeps eligibility evaluation separate from generation reservation', async () => {
        const repository = createRepository();
        const service = new InsightMilestoneService(repository);

        const eligibility = await service.evaluateEligibility(
            7,
            InsightGenerationTriggerReason.EntryAnalysisCompleted,
        );
        expect(repository.reserveGeneration).not.toHaveBeenCalled();

        const reservation = await service.reserveGeneration(
            7,
            eligibility,
            InsightGenerationTriggerReason.EntryAnalysisCompleted,
        );

        expect(reservation).toEqual({
            reserved: true,
            runId: 42,
            reasonCode: InsightGenerationReservationReason.Reserved,
        });
        expect(repository.reserveGeneration).toHaveBeenCalledWith(
            7,
            0,
            InsightGenerationTriggerReason.EntryAnalysisCompleted,
            eligibility.snapshot.latestAnalysisCheckpoint,
        );
    });

    it('blocks reservation when an active run exists', async () => {
        const repository = createRepository({
            findActiveGeneration: jest.fn().mockResolvedValue({
                id: 12,
                status: GenerationStatus.PROCESSING,
            }),
        });
        const service = new InsightMilestoneService(repository);

        const result = await service.evaluateEligibility(
            7,
            InsightGenerationTriggerReason.EntryAnalysisCompleted,
        );

        expect(result.status).toBe(InsightEligibilityStatus.AlreadyActive);
        expect(result.reasonCode).toBe(
            InsightEligibilityReason.GenerationAlreadyActive,
        );
    });
});
