import { CanActivate, ExecutionContext, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { RedisService } from 'src/core/config/redis/redis.service';

export type LoginRequest = Request & { loginRateLimitKey?: string };

@Injectable()
export class LoginRateLimitGuard implements CanActivate {
    constructor(private readonly redis: RedisService) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest<LoginRequest>();
        const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : '';
        // Invalid payloads are handled by validation and the separate IP limit.
        if (!email || email.length > 320) return true;
        const key = `rate:login:account:${createHash('sha256').update(email).digest('hex')}`;
        let result: { count: number; remainingMs: number };
        try {
            result = await this.redis.incrementRateLimit(key, 15 * 60_000);
        } catch {
            throw new ServiceUnavailableException('Login is temporarily unavailable. Please try again.');
        }
        if (result.count > 10) {
            const retryAfter = Math.max(1, Math.ceil(result.remainingMs / 1000));
            context.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfter));
            throw new HttpException({ statusCode: 429, message: 'Too many login attempts. Please try again later.', retryAfter }, 429);
        }
        request.loginRateLimitKey = key;
        return true;
    }
}
