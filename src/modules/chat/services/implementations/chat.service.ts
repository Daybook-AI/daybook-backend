import { AppLogger } from 'src/core/logging/app-logger';
import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';

import { ChatConversation, ChatMessage } from 'generated/prisma/client';
import { ChatRole } from 'generated/prisma/enums';

import { IApiResponse } from 'src/core/common/interface';
import { ErrorMessagesEnum } from 'src/core/enums/errors.enum';
import { SuccessMessagesEnum } from 'src/core/enums/success.enum';

import { IChatConversationRepository } from 'src/core/repositories/interface/chat-conversation-repo.interface';
import { IChatMessageRepository } from 'src/core/repositories/interface/chat-message-repo.interface';

import { CHAT_CONVERSATION_REPOSITORY, CHAT_MESSAGE_REPOSITORY, } from 'src/core/tokens/repository.token';

import { IAITextGenerator } from 'src/infra/ai/interfaces/ai-text-generator.interface';
import { AI_TEXT_GENERATOR } from 'src/infra/ai/tokens/ai.tokens';

import { CHAT_STREAM_SYSTEM_PROMPT, CHAT_SYSTEM_PROMPT, CHAT_TITLE_PROMPT } from 'src/infra/ai/prompts/chat-system.prompt';

import { IChatSendAnalytics, IChatService, IChatStreamEvent, IChatUsageStage } from 'src/modules/chat/services/interfaces/chat-service.interface';
import { ConfigService } from '@nestjs/config';
import { IUserMemoryService } from 'src/infra/user-memory-profile/user-memory-service.interface';
import { USER_MEMORY_SERVICE } from 'src/infra/user-memory-profile/tokens';
import { TAG_CACHE_SERVICE } from 'src/infra/tag-cache/tokens';
import { ITagCacheService } from 'src/infra/tag-cache/tag-cache.interface';
import { TAG_EXTRACTION_PROMPT } from 'src/infra/ai/prompts/extract-tags.prompt';
import { IAICompletionResult, IAIMessage, IAIUsage } from 'src/infra/ai/interfaces/ai-completion.types';
import { EmptyAIResponseError } from 'src/infra/ai/providers/empty-ai-response.error';
import { CONVERSATION_SUMMARY_SERVICE, ENTRY_ANALYSIS_SERVICE } from 'src/core/tokens/service.token';
import { IEntryAnalysisService } from 'src/modules/entry-analysis/services/interfaces/entry-analysis-service.interface';
import { TAG_EXTRACTION_FORMAT, parseChatTags } from '../../schemas/tag-extraction.schema';
import { AIMessageRole } from 'src/core/enums/ai-message-role.enum';
import { ResponseStatus } from 'src/core/enums/response-status.enum';
import { IConversationSummaryService } from 'src/modules/chat/services/interfaces/conversation-summary-service.interface';
import { aggregateChatUsage, usageStage } from './chat-usage';


@Injectable()
export class ChatService implements IChatService {
    private readonly logger = new AppLogger(ChatService.name);
    private readonly CHAT_HISTORY_LIMIT: number;

    constructor(
        private readonly _configService: ConfigService,

        @Inject(CHAT_CONVERSATION_REPOSITORY)
        private readonly _chatConversationRepository: IChatConversationRepository,
        @Inject(CHAT_MESSAGE_REPOSITORY)
        private readonly _chatMessageRepository: IChatMessageRepository,
        @Inject(AI_TEXT_GENERATOR)
        private readonly _aiTextGenerator: IAITextGenerator,
        @Inject(CONVERSATION_SUMMARY_SERVICE)
        private readonly _conversationSummaryService: IConversationSummaryService,
        @Inject(USER_MEMORY_SERVICE)
        private readonly _userMemoryService: IUserMemoryService,
        @Inject(TAG_CACHE_SERVICE)
        private readonly _tagCacheService: ITagCacheService,
        @Inject(ENTRY_ANALYSIS_SERVICE)
        private readonly _entryAnalysisService: IEntryAnalysisService,

    ) {
        const historyLimit = Number(this._configService.get('CHAT_HISTORY_LIMIT') ?? 20);
        this.CHAT_HISTORY_LIMIT = Number.isSafeInteger(historyLimit) && historyLimit > 0 ? historyLimit : 20;
    }


    async getConversations(userId: number): Promise<IApiResponse<ChatConversation[]>> {
        if (!Number.isInteger(userId) || userId <= 0) {
            throw new BadRequestException('Invalid user ID.');
        }

        const conversations = await this._chatConversationRepository.findAllByUserId(userId, 0, 50);

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.ChatConversationsFetchSuccess,
            data: conversations,
        };
    }

    async getConversation(
        userId: number,
        conversationId: number,
    ): Promise<IApiResponse<{
        conversation: ChatConversation;
        messages: ChatMessage[];
    }>> {
        if (!Number.isInteger(userId) || userId <= 0) {
            throw new BadRequestException('Invalid user ID.');
        }

        if (!Number.isInteger(conversationId) || conversationId <= 0) {
            throw new BadRequestException('Invalid conversation ID.');
        }

        const conversation = await this._chatConversationRepository.findByIdAndUserId(
            conversationId,
            userId,
        );

        if (!conversation) {
            throw new NotFoundException(ErrorMessagesEnum.ConversationNotFound);
        }

        const messages = await this._chatMessageRepository.findAllByConversationId(
            conversationId,
            0,
            200,
        );

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.ChatConversationFetchSuccess,
            data: {
                conversation,
                messages,
            },
        };
    }

    async renameConversation(
        userId: number,
        conversationId: number,
        title: string,
    ): Promise<IApiResponse<ChatConversation>> {
        const trimmedTitle = title?.trim();

        if (!Number.isInteger(userId) || userId <= 0) {
            throw new BadRequestException('Invalid user ID.');
        }

        if (!Number.isInteger(conversationId) || conversationId <= 0) {
            throw new BadRequestException('Invalid conversation ID.');
        }

        if (!trimmedTitle) {
            throw new BadRequestException('Conversation title cannot be empty.');
        }

        const conversation = await this._chatConversationRepository.findByIdAndUserId(
            conversationId,
            userId,
        );

        if (!conversation) {
            throw new NotFoundException(ErrorMessagesEnum.ConversationNotFound);
        }

        const renamedConversation = await this._chatConversationRepository.rename(conversationId, trimmedTitle);

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.ChatConversationRenameSuccess,
            data: renamedConversation,
        };
    }

    async deleteConversation(
        userId: number,
        conversationId: number,
    ): Promise<IApiResponse<{ success: boolean }>> {
        if (!Number.isInteger(userId) || userId <= 0) {
            throw new BadRequestException('Invalid user ID.');
        }

        if (!Number.isInteger(conversationId) || conversationId <= 0) {
            throw new BadRequestException('Invalid conversation ID.');
        }

        const conversation = await this._chatConversationRepository.findByIdAndUserId(
            conversationId,
            userId,
        );

        if (!conversation) {
            throw new NotFoundException(ErrorMessagesEnum.ConversationNotFound);
        }

        await this._chatConversationRepository.delete(conversationId);

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.ChatConversationDeleteSuccess,
            data: { success: true },
        };
    }

    async sendMessage(
        userId: number,
        content: string,
        conversationId: number | null,
    ): Promise<IApiResponse<{
        conversation: ChatConversation;
        messages: ChatMessage[];
        analytics?: IChatSendAnalytics;
    }>> {
        const startedAt = Date.now();

        if (
            !Number.isInteger(userId) ||
            userId <= 0 ||
            !content?.trim()
        ) {
            throw new BadRequestException(
                ErrorMessagesEnum.EmptySearchQuery,
            );
        }

        const parsedConversationId = conversationId !== null ? Number(conversationId) : null;

        if (
            conversationId !== null &&
            !Number.isInteger(parsedConversationId)
        ) {
            throw new BadRequestException(ErrorMessagesEnum.ConversationNotFound);
        }

        const conversation = conversationId !== null
            ? await this._chatConversationRepository.findByIdAndUserId(conversationId, userId,)
            : await this._chatConversationRepository.create(userId, 'New Chat');

        if (!conversation) {
            throw new NotFoundException(
                ErrorMessagesEnum.ConversationNotFound,
            );
        }

        const userMessage = await this._chatMessageRepository.create(
            conversation.id,
            ChatRole.USER,
            content.trim(),
        );

        const recentMessages = await this._chatMessageRepository.findRecentByConversationId(
            conversation.id,
            this.CHAT_HISTORY_LIMIT,
        );

        // Reverse to restore chronological order.
        const history = recentMessages
            .filter(msg => msg.id !== userMessage.id)
            .map(msg => ({
                role: msg.role,
                content: msg.content,
                date: msg.createdAt.toISOString()
            }))
            .reverse();

        const userMemoryFacts = await this._userMemoryService.getAllFacts(userId) ?? [];

        const tagGeneration = await this._generateTagsCurrentForMessage(userMessage.content, conversation.id, userId);
        const tagsFromLastMessage = tagGeneration.tags;
        if (tagGeneration.cacheable !== false) await this._tagCacheService.set(userMessage.content, tagsFromLastMessage);

        const relevantJournalEntries = await this._getJournalContext(userId, tagsFromLastMessage) ?? [];

        const conversationSummary = conversation.summary ?? '';
        const related = await this._findRelatedMessages(conversation.id, userMessage.content, recentMessages.map(m => m.id));
        this._logContextSizes(conversation.id, { history, related, conversationSummary, userMemoryFacts, relevantJournalEntries });

        const prompt = CHAT_SYSTEM_PROMPT
            .replace('{related_messages}', JSON.stringify(related))
            .replace('{recent_messages}', JSON.stringify(history))
            .replace('{conversation_summary}', JSON.stringify(conversationSummary))
            .replace('{user_memory}', JSON.stringify(userMemoryFacts))
            .replace('{journal_context}', JSON.stringify(relevantJournalEntries))
            .replace('{current_conversation_title}', JSON.stringify(conversation.title));

        const response = await this._aiTextGenerator.generate({
            messages: [
                {
                    role: AIMessageRole.System,
                    content: prompt,
                },
                {
                    role: AIMessageRole.User,
                    content: userMessage.content.toString()
                }
            ],
            options: {
                temperature: 0.7,
                maxTokens: 1_000,
                usageOperation: 'chat.reply',
                usageUserId: userId,
                usageConversationId: conversation.id,
            },
        });

        const parsedResponse = this._parseJsonContent<{ message?: string; title?: string }>(
            response.content,
            '{',
            '}',
        );

        if (!parsedResponse?.message?.trim()) {
            throw new BadRequestException('AI Response has no message body.');
        }

        const hasExistingTitle = Boolean(
            conversation.title && conversation.title !== 'New Chat',
        );

        const title =
            !hasExistingTitle && parsedResponse.title
                ? parsedResponse.title
                    .split(/\r?\n/, 1)[0]
                    .trim()
                    .replace(/^["'“”]+|["'“”]+$/g, '')
                    .slice(0, 60)
                    .trim() || conversation.title
                : conversation.title;

        const [assistantMessage, updatedConversation] = await Promise.all([
            this._chatMessageRepository.create(
                conversation.id,
                ChatRole.ASSISTANT,
                parsedResponse.message.trim(),
            ),
            this._chatConversationRepository.updateById(
                conversation.id,
                { title }
            )
        ]);

        if (!updatedConversation) {
            throw new NotFoundException(
                ErrorMessagesEnum.ConversationNotFound,
            );
        }

        this._conversationSummaryService.updateSummary(conversation.id)
            .catch(() => this.logger.warn('Failed to update conversation summary'));

        const usage = aggregateChatUsage([usageStage('tags', tagGeneration), usageStage('reply', response)]);

        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.ChatMessageSendSuccess,
            data: {
                conversation: updatedConversation,
                messages: [
                    userMessage,
                    assistantMessage,
                ] satisfies ChatMessage[],
                analytics: {
                    model: response.model,
                    durationMs: Date.now() - startedAt,
                    ...usage,
                    extractedTags: tagsFromLastMessage,
                    journalContextCount: relevantJournalEntries.length,
                    generatedAt: assistantMessage.createdAt.toISOString(),
                },
            },
        };
    }

    async sendMessageStream(
        userId: number,
        content: string,
        conversationId: number | null,
        emit: (event: IChatStreamEvent) => void,
        signal?: AbortSignal,
    ): Promise<void> {
        const startedAt = Date.now();

        if (!Number.isInteger(userId) || userId <= 0 || !content?.trim()) {
            throw new BadRequestException(ErrorMessagesEnum.EmptySearchQuery);
        }

        const parsedConversationId = conversationId !== null ? Number(conversationId) : null;
        if (conversationId !== null && !Number.isInteger(parsedConversationId)) {
            throw new BadRequestException(ErrorMessagesEnum.ConversationNotFound);
        }

        const conversation = conversationId !== null
            ? await this._chatConversationRepository.findByIdAndUserId(conversationId, userId)
            : await this._chatConversationRepository.create(userId, 'New Chat');

        if (!conversation) {
            throw new NotFoundException(ErrorMessagesEnum.ConversationNotFound);
        }

        const userMessage = await this._chatMessageRepository.create(
            conversation.id,
            ChatRole.USER,
            content.trim(),
        );

        emit({
            event: 'meta',
            data: { conversation, userMessage },
        });

        const [recentMessages, userMemoryFacts, tagGeneration] = await Promise.all([
            this._chatMessageRepository.findRecentByConversationId(
                conversation.id,
                this.CHAT_HISTORY_LIMIT,
            ),
            this._userMemoryService.getAllFacts(userId).then((facts) => facts ?? []),
            this._generateTagsCurrentForMessage(userMessage.content, conversation.id, userId),
        ]);

        const history = recentMessages
            .filter(msg => msg.id !== userMessage.id)
            .map((msg) => ({
                role: msg.role,
                content: msg.content,
                date: msg.createdAt.toISOString(),
            }))
            .reverse();

        const tagsFromLastMessage = tagGeneration.tags;
        if (tagGeneration.cacheable !== false) await this._tagCacheService.set(userMessage.content, tagsFromLastMessage);
        const relevantJournalEntries = (await this._getJournalContext(userId, tagsFromLastMessage)) ?? [];

        const related = await this._findRelatedMessages(conversation.id, userMessage.content, recentMessages.map(m => m.id));
        this._logContextSizes(conversation.id, { history, related, conversationSummary: conversation.summary, userMemoryFacts, relevantJournalEntries });

        const prompt = CHAT_STREAM_SYSTEM_PROMPT
            .replace('{related_messages}', JSON.stringify(related))
            .replace('{recent_messages}', JSON.stringify(history))
            .replace('{conversation_summary}', JSON.stringify(conversation.summary ?? ''))
            .replace('{user_memory}', JSON.stringify(userMemoryFacts))
            .replace('{journal_context}', JSON.stringify(relevantJournalEntries));

        let fullText = '';
        let resolvedModel = 'unknown';
        let streamInputTokens: number | undefined;
        let streamOutputTokens: number | undefined;
        let streamTotalTokens: number | undefined;
        let streamUsage: IAIUsage | undefined;
        let timeToFirstTokenMs: number | undefined;

        const completionRequest = {
            messages: [
                { role: AIMessageRole.System, content: prompt },
                { role: AIMessageRole.User, content: userMessage.content.toString() },
            ],
            options: { temperature: 0.7, maxTokens: 1_000, usageOperation: 'chat.reply', usageConversationId: conversation.id, usageUserId: userId },
        };

        if (this._aiTextGenerator.generateStream) {
            for await (const chunk of this._aiTextGenerator.generateStream({ ...completionRequest, stream: true }, signal)) {
                if (chunk.type === 'delta') {
                    timeToFirstTokenMs ??= Date.now() - startedAt;
                    fullText += chunk.text;
                    emit({ event: 'delta', data: { text: chunk.text } });
                } else {
                    resolvedModel = chunk.model;
                    streamInputTokens = chunk.inputTokens;
                    streamOutputTokens = chunk.outputTokens;
                    streamTotalTokens = chunk.totalTokens;
                    streamUsage = chunk.usage;
                }
            }
        } else {
            const fallback = await this._aiTextGenerator.generate({ ...completionRequest, stream: false });
            fullText = fallback.content;
            resolvedModel = fallback.model;
            streamInputTokens = fallback.inputTokens;
            streamOutputTokens = fallback.outputTokens;
            streamTotalTokens = fallback.usage?.totalTokens;
            streamUsage = fallback.usage;
            timeToFirstTokenMs = Date.now() - startedAt;
            emit({ event: 'delta', data: { text: fullText } });
        }

        const trimmedReply = fullText.trim();
        if (signal?.aborted) return;
        if (!trimmedReply) {
            if (signal?.aborted) {
                return;
            }
            throw new BadRequestException('AI Response has no message body.');
        }

        const assistantMessage = await this._chatMessageRepository.create(
            conversation.id,
            ChatRole.ASSISTANT,
            trimmedReply,
        );

        const finalConversation = conversation;
        const stages: IChatUsageStage[] = [
            usageStage('tags', tagGeneration),
            usageStage('reply', {
                model: resolvedModel,
                inputTokens: streamInputTokens,
                outputTokens: streamOutputTokens,
                usage: { ...streamUsage, totalTokens: streamUsage?.totalTokens ?? streamTotalTokens },
            }),
        ];
        this._conversationSummaryService.updateSummary(conversation.id)
            .catch(() => this.logger.warn('Failed to update conversation summary'));

        const usage = aggregateChatUsage(stages);

        if (!signal?.aborted) {
            emit({
                event: 'done',
                data: {
                    conversation: finalConversation,
                    assistantMessage,
                    analytics: {
                        model: resolvedModel,
                        durationMs: Date.now() - startedAt,
                        ...usage,
                        timeToFirstTokenMs,
                        extractedTags: tagsFromLastMessage,
                        journalContextCount: relevantJournalEntries.length,
                        generatedAt: assistantMessage.createdAt.toISOString(),
                    },
                },
            });
        }

        // The saved reply is complete. Finish the title even if the client disconnects.
        if (conversation.title === 'New Chat') {
            try {
                const generated = await this._generateConversationTitle(userMessage.content, trimmedReply, conversation.id, userId);
                const updated = await this._chatConversationRepository.setGeneratedTitleIfNew(conversation.id, generated.title);
                if (updated && !signal?.aborted) {
                    emit({ event: 'title', data: { conversation: updated } });
                }
            } catch (error) {
                this.logger.warn(`Failed to save title for conversation ${conversation.id}`);
            }
        }
    }

    private async _generateConversationTitle(userText: string, assistantText: string, conversationId: number, userId: number): Promise<{ title: string; usage: IChatUsageStage }> {
        const fallbackTitle = userText
            .split(/\r?\n/, 1)[0]
            .trim()
            .slice(0, 60)
            .trim() || 'New Chat';

        try {
            const res = await this._aiTextGenerator.generate({
                messages: [
                    { role: AIMessageRole.System, content: CHAT_TITLE_PROMPT },
                    {
                        role: AIMessageRole.User,
                        content: `User: ${userText.slice(0, 300)}\nAssistant: ${assistantText.slice(0, 300)}`,
                    },
                ],
                options: { temperature: 0.3, maxTokens: 40, usageOperation: 'chat.title', usageConversationId: conversationId, usageUserId: userId },
            });

            const cleaned = res.content
                .split(/\r?\n/, 1)[0]
                .trim()
                .replace(/^["'“”]+|["'“”]+$/g, '')
                .slice(0, 60)
                .trim();

            return { title: cleaned || fallbackTitle, usage: usageStage('title', res) };
        } catch (error) {
            return { title: fallbackTitle, usage: error instanceof EmptyAIResponseError ? usageStage('title', error) : { operation: 'title' } };
        }
    }

    private _parseJsonContent<T>(
        rawContent: string,
        openChar: '{' | '[',
        closeChar: '}' | ']',
    ): T {
        const cleaned = rawContent
            .trim()
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();

        try {
            return JSON.parse(cleaned) as T;
        } catch {
            const start = cleaned.indexOf(openChar);
            const end = cleaned.lastIndexOf(closeChar);
            if (start !== -1 && end > start) {
                return JSON.parse(cleaned.slice(start, end + 1)) as T;
            }
            throw new BadRequestException('Failed to parse AI response.');
        }
    }

    private async _generateTagsCurrentForMessage(text: string, conversationId: number, userId: number): Promise<{
        tags: string[];
        model?: string;
        inputTokens?: number;
        outputTokens?: number;
        usage?: IAIUsage;
        cacheable?: boolean;
    }> {
        const messages: IAIMessage[] = [
            {
                role: AIMessageRole.System,
                content: TAG_EXTRACTION_PROMPT
            },
            {
                role: AIMessageRole.User,
                content: text
            }
        ];

        let response: IAICompletionResult;
        try {
            response = await this._aiTextGenerator.generate({
                messages,
                options: {
                    temperature: 0.3,
                    maxTokens: 300,
                    usageOperation: 'chat.tags',
                    usageUserId: userId,
                    usageConversationId: conversationId,
                    responseFormat: TAG_EXTRACTION_FORMAT,
                },
            });
        } catch (error) {
            if (error instanceof EmptyAIResponseError) {
                this.logger.warn(`Tag extraction returned no content for conversation ${conversationId}; continuing chat without journal tags.`);
                return { tags: [], model: error.model, inputTokens: error.inputTokens, outputTokens: error.outputTokens, usage: error.usage, cacheable: false };
            }
            if (error instanceof ServiceUnavailableException) {
                this.logger.warn(`Tag extraction unavailable for conversation ${conversationId}; continuing chat without journal tags.`);
                return { tags: [], cacheable: false };
            }
            throw error;
        }
        let tags: string[] = [];
        let cacheable = true;
        try {
            tags = parseChatTags(response.content);
        } catch {
            cacheable = false;
            this.logger.warn(`Invalid tag extraction for conversation ${conversationId}; continuing chat without journal tags.`);
        }
        return { tags, model: response.model, inputTokens: response.inputTokens, outputTokens: response.outputTokens, usage: response.usage, cacheable };
    }

    private async _getJournalContext(userId: number, tags: string[]) {
        if (!tags.length) return [];
        const matchedJournalEntries = await this._entryAnalysisService.getEntryAnalysisByTagsAndUserId(userId, tags);
        return matchedJournalEntries.map(entries => ({
            date: entries.createdAt.toISOString().split('T')[0],
            summary: entries.summary,
            themes: entries.themes,
            emotionalTone: entries.emotionalTone,
            reflection: entries.reflection,
        }))
    }

    private async _findRelatedMessages(conversationId: number, query: string, excludedIds: number[]) {
        const stopWords = new Set(['about', 'after', 'again', 'also', 'been', 'could', 'from', 'have', 'that', 'them', 'then', 'there', 'these', 'they', 'this', 'what', 'when', 'where', 'which', 'with', 'would', 'your']);
        const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])]
            .filter(term => !stopWords.has(term)).slice(0, 8);
        if (!terms.length) return [];
        const candidates = await this._chatMessageRepository.findMatchingOlderMessages(conversationId, terms, excludedIds, 100);
        return candidates.map(message => ({ message, score: terms.filter(term => message.content.toLowerCase().includes(term)).length }))
            .sort((a, b) => b.score - a.score || b.message.id - a.message.id)
            .slice(0, 4)
            .map(({ message }) => ({ role: message.role, content: message.content.slice(0, 1200), date: message.createdAt.toISOString() }));
    }

    private _logContextSizes(conversationId: number, sections: Record<string, unknown>) {
        this.logger.debug(JSON.stringify({
            conversationId, contextCharacters: Object.fromEntries(
                Object.entries(sections).map(([name, value]) => [name, JSON.stringify(value ?? '').length]),
            )
        }));
    }
}
