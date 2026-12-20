import { ServiceUnavailableException } from '@nestjs/common';
import type { IAIUsage } from '../interfaces/ai-completion.types';

export class EmptyAIResponseError extends ServiceUnavailableException {
    constructor(
        public readonly model: string,
        public readonly inputTokens?: number,
        public readonly outputTokens?: number,
        public readonly usage?: IAIUsage,
        finishReason?: string | null,
    ) {
        super(
            finishReason === 'length'
                ? 'The AI reached its output token limit before producing a response.'
                : 'The AI provider returned an empty or invalid response',
        );
    }
}
