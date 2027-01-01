import { AppLogger } from 'src/core/logging/app-logger';
import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import type { IAIGenerationRequest, IAIUsage } from './interfaces/ai-completion.types';

@Injectable()
export class AIUsageRecorder {
    private readonly logger = new AppLogger(AIUsageRecorder.name);

    constructor(private readonly prisma: PrismaService) {}

    async record(request: IAIGenerationRequest, model: string, inputTokens?: number, outputTokens?: number, usage?: IAIUsage): Promise<void> {
        const operation = request.options?.usageOperation;
        if (!operation) return;
        try {
            await this.prisma.aIUsageRecord.create({ data: {
                userId: request.options?.usageUserId,
                conversationId: request.options?.usageConversationId,
                operation, model, inputTokens, outputTokens,
                totalTokens: usage?.totalTokens ?? (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined),
                cachedInputTokens: usage?.cachedInputTokens,
                cacheWriteTokens: usage?.cacheWriteTokens,
                reasoningTokens: usage?.reasoningTokens,
                costUsd: typeof usage?.cost === 'number' && Number.isFinite(usage.cost) && usage.cost >= 0 ? usage.cost : undefined,
            } });
        } catch {
            // Usage storage must not turn a successful provider response into a user-facing failure.
            this.logger.warn('Could not persist AI usage metadata');
        }
    }
}
