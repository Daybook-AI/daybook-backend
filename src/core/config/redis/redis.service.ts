import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from 'src/core/config/redis/redis.constant';

@Injectable()
export class RedisService {
    constructor(
        @Inject(REDIS_CLIENT)
        private readonly redis: Redis,
    ) { }

    async set(
        key: string,
        value: string,
        ttl?: number,
    ): Promise<string | null> {

        if (ttl) {
            return this.redis.set(
                key,
                value,
                'EX',
                ttl,
            );
        }

        return this.redis.set(key, value);
    }

    async get<T>(
        key: string,
    ): Promise<T | null> {
        return this.redis.get(key) as T;
    }

    async del(
        key: string,
    ): Promise<number> {
        return this.redis.del(key);
    }

    async rotateRefreshSession(
        currentJti: string,
        nextJti: string,
        userId: string,
        ttl: number,
    ): Promise<boolean> {
        const result = await this.redis.eval(
            "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end; redis.call('DEL', KEYS[1]); redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[2]); return 1",
            2,
            `refresh:${currentJti}`,
            `refresh:${nextJti}`,
            userId,
            ttl,
        );

        return Number(result) === 1;
    }

    async exists(
        key: string,
    ): Promise<number> {
        return this.redis.exists(key);
    }

    async ping(): Promise<void> {
        await this.redis.ping();
    }

    async incrementRateLimit(key: string, ttlMs: number): Promise<{ count: number; remainingMs: number }> {
        const result = await this.redis.eval(
            "local count = redis.call('INCR', KEYS[1]); local ttl = redis.call('PTTL', KEYS[1]); if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end; return {count, ttl}",
            1, key, ttlMs,
        ) as [number, number];
        return { count: Number(result[0]), remainingMs: Number(result[1]) };
    }

    async releaseRateLimitAttempt(key: string): Promise<void> {
        await this.redis.eval(
            "local count = tonumber(redis.call('GET', KEYS[1]) or '0'); if count > 0 then return redis.call('DECR', KEYS[1]) end; return 0",
            1, key,
        );
    }

    async setEx(
        key: string,
        ttl: number,
        value: string,
    ): Promise<void> {
        await this.redis.setex(key, ttl, value);
    }

}
