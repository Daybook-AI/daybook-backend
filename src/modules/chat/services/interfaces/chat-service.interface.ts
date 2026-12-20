
import { ChatConversation, ChatMessage } from 'generated/prisma/client';
import { IApiResponse } from 'src/core/common/interface';
import { IAIUsage } from 'src/infra/ai/interfaces/ai-completion.types';

export interface IChatUsageStage extends IAIUsage {
    operation: 'tags' | 'reply' | 'title';
    model?: string;
    inputTokens?: number;
    outputTokens?: number;
}

export interface IChatSendAnalytics {
    model: string;
    durationMs: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    usageByStage?: IChatUsageStage[];
    usageComplete?: boolean;
    cachedInputTokens?: number;
    cost?: number;
    timeToFirstTokenMs?: number;
    extractedTags: string[];
    journalContextCount: number;
    generatedAt: string;
}

export type IChatStreamEvent =
    | {
        event: 'meta';
        data: {
            conversation: ChatConversation;
            userMessage: ChatMessage;
        };
    }
    | {
        event: 'delta';
        data: {
            text: string;
        };
    }
    | {
        event: 'title';
        data: {
            conversation: ChatConversation;
        };
    }
    | {
        event: 'done';
        data: {
            conversation: ChatConversation;
            assistantMessage: ChatMessage;
            analytics?: IChatSendAnalytics;
        };
    }
    | {
        event: 'error';
        data: {
            message: string;
        };
    };

export interface IChatService {
    getConversations(userId: number): Promise<IApiResponse<ChatConversation[]>>;

    getConversation(
        userId: number,
        conversationId: number,
    ): Promise<IApiResponse<{
        conversation: ChatConversation;
        messages: ChatMessage[];
    }>>;

    renameConversation(
        userId: number,
        conversationId: number,
        title: string,
    ): Promise<IApiResponse<ChatConversation>>;

    deleteConversation(
        userId: number,
        conversationId: number,
    ): Promise<IApiResponse<{ success: boolean }>>;

    sendMessage(
        userId: number,
        content: string,
        conversationId: number | null,
    ): Promise<IApiResponse<{
        conversation: ChatConversation;
        messages: ChatMessage[];
        analytics?: IChatSendAnalytics;
    }>>;

    sendMessageStream(
        userId: number,
        content: string,
        conversationId: number | null,
        emit: (event: IChatStreamEvent) => void,
        signal?: AbortSignal,
    ): Promise<void>;
}
