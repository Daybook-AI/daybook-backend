import { ServiceUnavailableException } from '@nestjs/common';

export type AIProviderFailureKind = 'timeout' | 'quota' | 'rate_limit' | 'unavailable';

export class AIProviderUnavailableError extends ServiceUnavailableException {
    constructor(public readonly kind: AIProviderFailureKind, public readonly retryAfterSeconds?: number) {
        const messages: Record<AIProviderFailureKind, string> = {
            timeout: 'The AI provider timed out. Please try again.',
            quota: 'The AI provider quota has been reached. Please try again after it resets.',
            rate_limit: 'The AI provider is temporarily rate-limited. Please try again shortly.',
            unavailable: 'The AI provider is temporarily unavailable. Please try again.',
        };
        super({ statusCode: 503, code: `AI_${kind.toUpperCase()}`, message: messages[kind],
            ...(retryAfterSeconds !== undefined ? { retryAfter: retryAfterSeconds } : {}) });
    }
}
