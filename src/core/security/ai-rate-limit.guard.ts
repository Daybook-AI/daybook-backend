import {
    applyDecorators, CanActivate, ExecutionContext, HttpException, HttpStatus,
    Injectable, SetMetadata, ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RedisService } from 'src/core/config/redis/redis.service';
import type { Request } from 'express';
import type { Response } from 'express';

const RATE_POLICY = 'ai-rate-policy';
const WINDOW_MS = 60_000;
const LIMITS = { chat: 12, analysis: 15, journal: 20 } as const;
type RatePolicy = keyof typeof LIMITS;

export function AiRateLimit(policy: RatePolicy) {
    return applyDecorators(SetMetadata(RATE_POLICY, policy), UseGuards(AiRateLimitGuard));
}

@Injectable()
export class AiRateLimitGuard implements CanActivate {
    constructor(private readonly reflector: Reflector, private readonly redis: RedisService) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const policy = this.reflector.get<RatePolicy>(RATE_POLICY, context.getHandler());
        const request = context.switchToHttp().getRequest<Request & { user?: { sub?: number } }>();
        const userId = Number(request.user?.sub);
        if (!policy || !Number.isSafeInteger(userId) || userId <= 0) {
            throw new ServiceUnavailableException('Rate limit policy unavailable');
        }

        let result: { count: number; remainingMs: number };
        try {
            result = await this.redis.incrementRateLimit(`rate:ai:${policy}:${userId}`, WINDOW_MS);
        } catch {
            throw new ServiceUnavailableException('AI requests are temporarily unavailable');
        }
        if (result.count > LIMITS[policy]) {
            const retryAfter = Math.max(1, Math.ceil(result.remainingMs / 1000));
            context.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfter));
            throw new HttpException({
                statusCode: HttpStatus.TOO_MANY_REQUESTS,
                message: 'You have reached the request limit. Please try again shortly.',
                retryAfter,
            }, HttpStatus.TOO_MANY_REQUESTS);
        }
        return true;
    }
}
