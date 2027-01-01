import { AIMessageRole } from 'src/core/enums/ai-message-role.enum';

export { AIMessageRole };

export interface IAIMessage {
    role: AIMessageRole;
    content: string;
}

export interface IAICompletionOptions {
    temperature?: number;
    maxTokens?: number;
    usageOperation?: string;
    usageConversationId?: number;
    usageUserId?: number;
    responseFormat?: { type: 'json_object' } | {
        type: 'json_schema';
        json_schema: {
            name: string;
            strict: boolean;
            schema: Record<string, unknown>;
        };
    };
}

export interface IAIGenerationRequest {
    messages: IAIMessage[];
    options?: IAICompletionOptions;
}

export interface IAICompletionRequest extends IAIGenerationRequest {
    stream?: false;
}

export interface IAIStreamRequest extends IAIGenerationRequest {
    stream: true;
}

export interface IAICompletionResult {
    content: string;
    model: string;
    inputTokens?: number;
    outputTokens?: number;
    usage?: IAIUsage;
}

export interface IAIUsage {
    totalTokens?: number;
    cachedInputTokens?: number;
    cacheWriteTokens?: number;
    reasoningTokens?: number;
    cost?: number;
}

export type IAIStreamChunk =
    | {
        type: 'delta';
        text: string;
    }
    | {
        type: 'done';
        model: string;
        inputTokens?: number;
        outputTokens?: number;
        totalTokens?: number;
        usage?: IAIUsage;
    };
