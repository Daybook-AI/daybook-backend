import { ServiceUnavailableException } from '@nestjs/common';
import { AiRateLimitGuard } from './ai-rate-limit.guard';

describe('AI rate limiting', () => {
    const setHeader = jest.fn();
    const context = {
        getHandler: () => 'handler',
        switchToHttp: () => ({
            getRequest: () => ({ user: { sub: 42 } }),
            getResponse: () => ({ setHeader }),
        }),
    };
    const reflector = { get: jest.fn().mockReturnValue('chat') };
    const redis = { incrementRateLimit: jest.fn() };
    const guard = new AiRateLimitGuard(reflector as any, redis as any);

    beforeEach(() => jest.clearAllMocks());

    it('uses a shared per-user key and permits requests within the limit', async () => {
        redis.incrementRateLimit.mockResolvedValue({ count: 12, remainingMs: 5000 });
        await expect(guard.canActivate(context as any)).resolves.toBe(true);
        expect(redis.incrementRateLimit).toHaveBeenCalledWith('rate:ai:chat:42', 60000);
    });

    it('returns 429 with retry guidance when the limit is exceeded', async () => {
        redis.incrementRateLimit.mockResolvedValue({ count: 13, remainingMs: 7400 });
        await expect(guard.canActivate(context as any)).rejects.toMatchObject({ status: 429 });
        expect(setHeader).toHaveBeenCalledWith('Retry-After', '8');
    });

    it('fails closed when Redis is unavailable', async () => {
        redis.incrementRateLimit.mockRejectedValue(new Error('unavailable'));
        await expect(guard.canActivate(context as any)).rejects.toBeInstanceOf(ServiceUnavailableException);
    });
});
