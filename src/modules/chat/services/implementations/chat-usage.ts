import { IAIUsage } from 'src/infra/ai/interfaces/ai-completion.types';
import { IChatUsageStage } from '../interfaces/chat-service.interface';

export function usageStage(
    operation: IChatUsageStage['operation'],
    result: { model?: string; inputTokens?: number; outputTokens?: number; usage?: IAIUsage },
): IChatUsageStage {
    const { inputTokens, outputTokens, usage } = result;
    return {
        operation,
        model: result.model,
        ...usage,
        inputTokens,
        outputTokens,
        totalTokens:
            usage?.totalTokens ??
            (inputTokens !== undefined && outputTokens !== undefined
                ? inputTokens + outputTokens
                : undefined),
    };
}

export function aggregateChatUsage(stages: IChatUsageStage[]) {
    const sum = (key: 'inputTokens' | 'outputTokens' | 'totalTokens' | 'cachedInputTokens' | 'cost') => {
        const reported = stages.map((stage) => stage[key]);
        return reported.every((value) => value !== undefined)
            ? reported.reduce<number>((total, value) => total + (value ?? 0), 0)
            : undefined;
    };
    return {
        inputTokens: sum('inputTokens'),
        outputTokens: sum('outputTokens'),
        totalTokens: sum('totalTokens'),
        cachedInputTokens: sum('cachedInputTokens'),
        cost: sum('cost'),
        usageComplete: stages.every(
            (stage) =>
                stage.inputTokens !== undefined &&
                stage.outputTokens !== undefined &&
                stage.totalTokens !== undefined,
        ),
        usageByStage: stages,
    };
}
