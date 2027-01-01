import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import { LoginRateLimitGuard } from './login-rate-limit.guard';

describe('LoginRateLimitGuard', () => {
    function setup() {
        const counters = new Map<string, number>();
        const redis = { incrementRateLimit: jest.fn(async (key: string) => {
            const count = (counters.get(key) ?? 0) + 1;
            counters.set(key, count);
            return { count, remainingMs: 45_000 };
        }) };
        const response = { setHeader: jest.fn() };
        const run = (email: string) => {
            const request = { body: { email } };
            const context = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }) };
            return new LoginRateLimitGuard(redis as any).canActivate(context as any);
        };
        return { run, redis, response };
    }

    it('allows different accounts from the same network and limits repeated attempts for one account', async () => {
        const { run, redis, response } = setup();
        for (let i = 0; i < 20; i++) await expect(run(`person${i}@example.com`)).resolves.toBe(true);
        for (let i = 0; i < 10; i++) await expect(run(' TARGET@example.com ')).resolves.toBe(true);
        await expect(run('target@example.com')).rejects.toBeInstanceOf(HttpException);
        expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '45');
        expect(redis.incrementRateLimit.mock.calls[20][0]).not.toContain('target@example.com');
    });

    it('fails closed when the account limiter is unavailable', async () => {
        const { run, redis } = setup();
        redis.incrementRateLimit.mockRejectedValueOnce(new Error('offline'));
        await expect(run('person@example.com')).rejects.toBeInstanceOf(ServiceUnavailableException);
    });
});
