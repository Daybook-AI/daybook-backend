import { InsightDecisionProcessor } from './insight-decision-processor';

describe('InsightDecisionProcessor', () => {
    it('delegates all persistence to the lifecycle service', async () => {
        const lifecycle = {
            processValidatedDecisions: jest.fn().mockResolvedValue(undefined),
        };
        const processor =
            new InsightDecisionProcessor(lifecycle as any);

        await processor.processAndComplete([], {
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
        });

        expect(
            lifecycle.processValidatedDecisions,
        ).toHaveBeenCalledWith(
            [],
            expect.objectContaining({
                runId: 9,
                workerId: 'worker-1',
            }),
        );
    });
});
