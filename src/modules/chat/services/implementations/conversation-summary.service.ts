import { AppLogger } from 'src/core/logging/app-logger';
import { Injectable, Inject, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ChatRole } from 'generated/prisma/enums';
import { AIMessageRole } from 'src/core/enums/ai-message-role.enum';
import { ConversationSummaryAction } from 'src/core/enums/conversation-summary.enum';

import { IChatConversationRepository } from 'src/core/repositories/interface/chat-conversation-repo.interface';
import { IChatMessageRepository } from 'src/core/repositories/interface/chat-message-repo.interface';

import { CHAT_CONVERSATION_REPOSITORY, CHAT_MESSAGE_REPOSITORY, } from 'src/core/tokens/repository.token';

import { IAITextGenerator } from 'src/infra/ai/interfaces/ai-text-generator.interface';
import { CONVERSATION_SUMMARY_COMPRESSION_PROMPT, CONVERSATION_SUMMARY_UPDATE_PROMPT } from 'src/infra/ai/prompts/conversation-summary.prompts';
import { AI_TEXT_GENERATOR } from 'src/infra/ai/tokens/ai.tokens';
import { IConversationSummaryService } from 'src/modules/chat/services/interfaces/conversation-summary-service.interface';

@Injectable()
export class ConversationSummaryService implements IConversationSummaryService {
    private readonly RECENT_MESSAGES_TO_KEEP: number;
    private readonly SUMMARY_MAX_LENGTH: number;
    private readonly SUMMARY_COMPRESSION_THRESHOLD: number;
    private readonly SUMMARY_COMPRESSION_TARGET: number;
    private readonly SUMMARY_UPDATE_MAX_TOKENS: number;
    private readonly SUMMARY_COMPRESSION_MAX_TOKENS: number;
    private readonly MAX_UPDATE_ATTEMPTS: number;


    private readonly logger = new AppLogger(
        ConversationSummaryService.name,
    );

    constructor(
        private readonly _configService: ConfigService,

        @Inject(CHAT_CONVERSATION_REPOSITORY)
        private readonly _conversationRepository: IChatConversationRepository,

        @Inject(CHAT_MESSAGE_REPOSITORY)
        private readonly _messageRepository: IChatMessageRepository,

        @Inject(AI_TEXT_GENERATOR)
        private readonly _aiTextGenerator: IAITextGenerator,
    ) {
        this.RECENT_MESSAGES_TO_KEEP = Number(this._configService.get('CHAT_HISTORY_LIMIT') ?? 20);
        this.SUMMARY_MAX_LENGTH = Number(this._configService.get('SUMMARY_MAX_LENGTH') ?? 2000);
        this.SUMMARY_COMPRESSION_THRESHOLD = Number(this._configService.get('SUMMARY_COMPRESSION_THRESHOLD') ?? 1600);
        this.SUMMARY_COMPRESSION_TARGET = Number(this._configService.get('SUMMARY_COMPRESSION_TARGET') ?? 1500);
        this.SUMMARY_UPDATE_MAX_TOKENS = Number(this._configService.get('SUMMARY_UPDATE_MAX_TOKENS') ?? 700);
        this.SUMMARY_COMPRESSION_MAX_TOKENS = Number(this._configService.get('SUMMARY_COMPRESSION_MAX_TOKENS') ?? 1000);
        this.MAX_UPDATE_ATTEMPTS = Number(this._configService.get('MAX_UPDATE_ATTEMPTS') ?? 3);
    }


    async updateSummary(conversationId: number): Promise<void> {
        const startTime = Date.now();


        for (
            let attempt = 1;
            attempt <= this.MAX_UPDATE_ATTEMPTS;
            attempt++
        ) {

            const conversation = await this._conversationRepository.findById(conversationId);

            if (!conversation) {
                this.logger.debug('no conversation found.')
                return;
            }

            const pendingMessages = await this._messageRepository.findAfterMessageId(
                conversationId,
                conversation.summaryThroughMessageId,
            );

            if (pendingMessages.length <= this.RECENT_MESSAGES_TO_KEEP) {
                this.logger.debug('recent messages limit nit met.');
                return;
            }

            const messagesToSummarize = pendingMessages.slice(
                0,
                pendingMessages.length - this.RECENT_MESSAGES_TO_KEEP,
            );

            const latestMessageId = messagesToSummarize[messagesToSummarize.length - 1].id;

            try {

                // Generate a compact note from only the new messages.
                const newSummary = await this._generateNewSummary(
                    conversation.summary,
                    messagesToSummarize.map(m => ({
                        role: m.role as ChatRole,
                        content: m.content
                    })),
                    conversationId,
                    conversation.userId,
                );

                // Append new notes to the existing summary.
                let updatedSummary = this._appendSummary(
                    conversation.summary,
                    newSummary,
                );

                // Compress when the accumulated summary reaches its threshold.
                if (
                    this._getCharacterCount(updatedSummary)
                    >= this.SUMMARY_COMPRESSION_THRESHOLD
                ) {
                    updatedSummary = await this._compressSummary(updatedSummary, conversationId, conversation.userId);
                }

                // Never persist a summary exceeding the maximum.
                if (
                    this._getCharacterCount(updatedSummary)
                    > this.SUMMARY_MAX_LENGTH
                ) {
                    throw new InternalServerErrorException(
                        'Generated summary exceeds the maximum length.',
                    );
                }

                // Optimistic locking prevents overwriting a newer summary.
                const saved = await this._conversationRepository
                    .updateSummaryIfVersionMatches(
                        conversationId,
                        conversation.summaryVersion,
                        updatedSummary || null,
                        latestMessageId,
                    );

                if (saved) {
                    this.logger.log(
                        `updateSummary completed for conversation ${conversationId} ` +
                        `in ${Date.now() - startTime}ms, attempts: ${attempt}`
                    );

                    this.logger.log(
                        `Conversation ${conversationId} summary updated. ` +
                        `Length: ${this._getCharacterCount(updatedSummary)}`,
                    );

                    return;
                }

                // Another request updated the summary.
                // Reload the latest summary and retry.
                this.logger.warn(
                    `Version conflict on attempt ${attempt} for conversation ${conversationId}. ` +
                    `Expected v${conversation.summaryVersion}, will retry.`
                );

            } catch (error: unknown) {

                this.logger.warn(
                    `Summary update failed for conversation ${conversationId}: ` +
                    `${error instanceof Error ? error.name : 'UnknownError'}`,
                );

                throw error;
            }
        }

        throw new InternalServerErrorException(
            'Unable to update conversation summary after multiple attempts.',
        );
    }

    private async _generateNewSummary(
        existingSummary: string | null,
        messages: {
            role: ChatRole;
            content: string;
        }[],
        conversationId: number,
        userId: number,
    ): Promise<string> {
        const aiStart = Date.now();

        const transcript = messages
            .map((message) => {
                const role =
                    message.role === ChatRole.USER
                        ? 'USER'
                        : 'ASSISTANT';

                return `${role}: ${message.content}`;
            })
            .join('\n\n');

        const prompt =
            CONVERSATION_SUMMARY_UPDATE_PROMPT
                .replace(
                    '{{EXISTING_SUMMARY}}',
                    existingSummary || 'No existing memory.',
                )
                .replace(
                    '{{NEW_MESSAGES}}',
                    transcript,
                );

        const response = await this._aiTextGenerator.generate({
            messages: [
                {
                    role: AIMessageRole.System,
                    content: prompt,
                },
                {
                    role: AIMessageRole.User,
                    content: 'Extract the important new information.',
                },
            ],
            options: {
                temperature: 0.2,
                maxTokens: this.SUMMARY_UPDATE_MAX_TOKENS,
                usageOperation: 'chat.summary.update',
                usageUserId: userId,
                usageConversationId: conversationId,
            },
        });

        this.logger.debug(
            `generateNewSummary AI call: ${Date.now() - aiStart}ms, ` +
            `tokens: ${response.usage?.totalTokens ?? 'unknown'}`
        );

        const result = response.content.trim();

        if (result.toUpperCase() === ConversationSummaryAction.NoUpdate) {
            return '';
        }

        if (!result) {
            throw new InternalServerErrorException(
                'Summary generation returned an empty response.',
            );
        }

        return result;
    }

    private _appendSummary(existingSummary: string | null, newSummary: string): string {
        if (!newSummary.trim()) {
            return existingSummary || '';
        }

        if (!existingSummary?.trim()) {
            return newSummary.trim();
        }

        return `${existingSummary.trim()}\n${newSummary.trim()}`;
    }

    private async _compressSummary(summary: string, conversationId: number, userId: number): Promise<string> {
        const aiStart = Date.now();

        const prompt =
            CONVERSATION_SUMMARY_COMPRESSION_PROMPT
                .replace('{{SUMMARY}}', summary)
                .replace(
                    '1500 characters',
                    `${this.SUMMARY_COMPRESSION_TARGET} characters`,
                );

        const response = await this._aiTextGenerator.generate({
            messages: [
                {
                    role: AIMessageRole.System,
                    content: prompt,
                },
                {
                    role: AIMessageRole.User,
                    content: 'Compress the conversation memory.',
                },
            ],
            options: {
                temperature: 0.1,
                maxTokens: this.SUMMARY_COMPRESSION_MAX_TOKENS,
                usageOperation: 'chat.summary.compress',
                usageUserId: userId,
                usageConversationId: conversationId,
            },
        });

        const compressedSummary = response.content.trim();

        this.logger.debug(
            `compressSummary AI call: ${Date.now() - aiStart}ms, ` +
            `inputLength: ${summary.length}, outputLength: ${compressedSummary.length}`
        );

        if (!compressedSummary) {
            throw new InternalServerErrorException(
                'Summary compression returned an empty response.',
            );
        }

        if (
            this._getCharacterCount(compressedSummary)
            > this.SUMMARY_MAX_LENGTH
        ) {
            throw new InternalServerErrorException(
                'Compressed summary still exceeds the maximum character limit.',
            );
        }

        return compressedSummary;
    }

    private _getCharacterCount(value: string): number {
        return Array.from(value).length;
    }
}
