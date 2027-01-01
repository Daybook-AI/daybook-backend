import { AIMessageRole } from 'src/core/enums/ai-message-role.enum';
import { AIUsageRecorder } from './ai-usage-recorder';

describe('AIUsageRecorder', () => {
    const request = { messages: [{ role: AIMessageRole.User, content: 'private journal text' }],
        options: { usageOperation: 'insight.generate', usageUserId: 7 } };

    it('persists metadata and reported USD cost without prompt content', async () => {
        const create = jest.fn().mockResolvedValue({});
        const recorder = new AIUsageRecorder({ aIUsageRecord: { create } } as any);
        await recorder.record(request, 'model', 10, 5, { totalTokens: 15, cost: 0.002, reasoningTokens: 2 });
        expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: 7, operation: 'insight.generate',
            model: 'model', inputTokens: 10, outputTokens: 5, totalTokens: 15, costUsd: 0.002, reasoningTokens: 2 }) });
        expect(JSON.stringify(create.mock.calls)).not.toContain('private journal text');
    });

    it('leaves unknown costs unset and tolerates storage failure', async () => {
        const create = jest.fn().mockRejectedValue(new Error('database unavailable'));
        const recorder = new AIUsageRecorder({ aIUsageRecord: { create } } as any);
        await expect(recorder.record(request, 'model')).resolves.toBeUndefined();
        expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ costUsd: undefined }) });
    });
});
