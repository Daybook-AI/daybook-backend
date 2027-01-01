import { isTransientAIError, withAIRetry } from './ai-retry-policy';

describe('AI retry policy', () => {
    it.each([429, 500, 502, 503])('classifies HTTP %i as transient', status => {
        expect(isTransientAIError({ status })).toBe(true);
    });

    it.each([400, 401, 403])('does not retry HTTP %i', async status => {
        const error = { status };
        const action = jest.fn().mockRejectedValue(error);
        await expect(withAIRetry(action)).rejects.toBe(error);
        expect(action).toHaveBeenCalledTimes(1);
    });

    it('does not retry daily quota or long Retry-After', async () => {
        for (const error of [
            { status: 429, error: { metadata: { limit_source: 'openrouter_free_tier_daily' } } },
            { status: 429, headers: new Headers({ 'retry-after': '60' }) },
        ]) {
            const action = jest.fn().mockRejectedValue(error);
            await expect(withAIRetry(action)).rejects.toBe(error);
            expect(action).toHaveBeenCalledTimes(1);
        }
    });

    it('retries a transient failure at most once', async () => {
        const error = { status: 503, headers: new Headers({ 'retry-after': '0' }) };
        const action = jest.fn().mockRejectedValue(error);
        await expect(withAIRetry(action)).rejects.toBe(error);
        expect(action).toHaveBeenCalledTimes(2);
    });

    it('does not start when cancelled', async () => {
        const action = jest.fn();
        await expect(withAIRetry(action, { signal: AbortSignal.abort() })).rejects.toBeDefined();
        expect(action).not.toHaveBeenCalled();
    });
});
