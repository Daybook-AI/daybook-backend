import { InsightMilestoneService } from './insight-milestone.service';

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
                reasonCode: 'RESERVED',
            }),
            ...overrides,
        }) as any;

    it('returns initial eligibility only after the initial thresholds are met', async () => {
        const repository = createRepository();
        const service = new InsightMilestoneService(repository);

        const result = await service.evaluateEligibility(
            7,
            'entry_analysis_completed',
        );

        expect(result.status).toBe('ELIGIBLE');
        expect(result.reasonCode).toBe('INITIAL_THRESHOLD_MET');
        expect(result.snapshot.latestAnalysisCheckpoint).toBe(20);
    });

    it('does not count a failed generation as a successful baseline', async () => {
        const failedRun = {
            id: 99,
            status: 'FAILED',
            completedAt: new Date(),
            outputCheckpoint: 200,
        };
        const repository = createRepository({
            findLatestCompletedGeneration: jest
                .fn()
                .mockResolvedValue(null),
        });
        const service = new InsightMilestoneService(repository);

        await service.evaluateEligibility(7, 'entry_analysis_completed');

        expect(failedRun.status).toBe('FAILED');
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
            'entry_analysis_completed',
        );

        expect(result.eligible).toBe(false);
        expect(result.reasonCode).toBe(
            'INITIAL_ENTRIES_INSUFFICIENT',
        );
    });

    it('keeps eligibility evaluation separate from generation reservation', async () => {
        const repository = createRepository();
        const service = new InsightMilestoneService(repository);

        const eligibility = await service.evaluateEligibility(
            7,
            'entry_analysis_completed',
        );
        expect(repository.reserveGeneration).not.toHaveBeenCalled();

        const reservation = await service.reserveGeneration(
            7,
            eligibility,
            'entry_analysis_completed',
        );

        expect(reservation).toEqual({
            reserved: true,
            runId: 42,
            reasonCode: 'RESERVED',
        });
        expect(repository.reserveGeneration).toHaveBeenCalledWith(
            7,
            20,
            'entry_analysis_completed',
        );
    });

    it('blocks reservation when an active run exists', async () => {
        const repository = createRepository({
            findActiveGeneration: jest.fn().mockResolvedValue({
                id: 12,
                status: 'PROCESSING',
            }),
        });
        const service = new InsightMilestoneService(repository);

        const result = await service.evaluateEligibility(
            7,
            'entry_analysis_completed',
        );

        expect(result.status).toBe('ALREADY_ACTIVE');
        expect(result.reasonCode).toBe(
            'GENERATION_ALREADY_ACTIVE',
        );
    });
});
