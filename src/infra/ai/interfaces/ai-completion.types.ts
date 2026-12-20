import { AIMessageRole } from 'src/core/enums/ai-message-role.enum';

export { AIMessageRole };

export interface IAIMessage {
    role: AIMessageRole;
    content: string;
}

export interface IAICompletionOptions {
    temperature?: number;
    maxTokens?: number;
    responseFormat?: {
        type: 'json_object';
    };
}

export interface IAICompletionRequest {
    messages: IAIMessage[];
    options?: IAICompletionOptions;
}

export interface IAICompletionResult {
    content: string;
    model: string;
    inputTokens?: number;
    outputTokens?: number;
    usage?: {
        totalTokens?: number
    }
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
    };