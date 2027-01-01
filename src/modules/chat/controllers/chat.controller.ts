import { Body, Controller, Delete, Get, HttpException, Inject, Param, ParseIntPipe, Patch, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { IApiResponse } from 'src/core/common/interface';
import { CurrentUser } from 'src/core/decorators/current-user.decorator';
import { AiRateLimit } from 'src/core/security/ai-rate-limit.guard';
import { ChatConversation, ChatMessage } from 'generated/prisma/client';
import { CHAT_SERVICE } from 'src/core/tokens/service.token';
import { NewMessageDto } from 'src/modules/chat/dtos/chat.dto';
import { IChatService } from 'src/modules/chat/services/interfaces/chat-service.interface';
import { AIProviderUnavailableError } from 'src/infra/ai/providers/ai-provider-unavailable.error';

@Controller('chat')
export class ChatController {

    constructor(
        @Inject(CHAT_SERVICE)
        private readonly _chatService: IChatService,
    ) { }

    @Post('message')
    @AiRateLimit('chat')
    async sendOrCreateConversations(
        @CurrentUser('sub') userId: number,
        @Body() newMessageDto: NewMessageDto,
    ): Promise<IApiResponse<{ conversation: ChatConversation; messages: ChatMessage[] }>> {
        return this._chatService.sendMessage(
            userId,
            newMessageDto.content,
            newMessageDto.conversationId,
        );
    }

    @Post('message/stream')
    @AiRateLimit('chat')
    async streamMessage(
        @CurrentUser('sub') userId: number,
        @Body() newMessageDto: NewMessageDto,
        @Req() req: Request,
        @Res() res: Response,
    ): Promise<void> {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();

        const abortController = new AbortController();
        const onClose = () => {
            if (!res.writableEnded) {
                abortController.abort();
            }
        };
        req.on('close', onClose);

        const writeEvent = (event: string, data: unknown) => {
            if (res.writableEnded || abortController.signal.aborted) {
                return;
            }
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        try {
            await this._chatService.sendMessageStream(
                userId,
                newMessageDto.content,
                newMessageDto.conversationId,
                (evt) => writeEvent(evt.event, evt.data),
                abortController.signal,
            );
        } catch (error: unknown) {
            if (!abortController.signal.aborted) {
                if (error instanceof AIProviderUnavailableError) {
                    writeEvent('error', { message: error.message, kind: error.kind, retryAfter: error.retryAfterSeconds });
                    return;
                }
                const message = error instanceof HttpException && error.getStatus() < 500
                    ? error.message
                    : 'Something went wrong while streaming. Please try again.';
                writeEvent('error', { message });
            }
        } finally {
            req.off('close', onClose);
            if (!res.writableEnded) {
                res.end();
            }
        }
    }

    @Get('conversations')
    async loadConversations(
        @CurrentUser('sub') userId: number,
    ): Promise<IApiResponse<ChatConversation[]>> {
        return this._chatService.getConversations(userId);
    }

    @Get('conversations/:id')
    async loadConversationById(
        @CurrentUser('sub') userId: number,
        @Param('id', ParseIntPipe) conversationId: number,
    ): Promise<IApiResponse<{ conversation: ChatConversation; messages: ChatMessage[] }>> {
        return this._chatService.getConversation(userId, conversationId);
    }

    @Patch('conversations/:id')
    async renameConversationById(
        @CurrentUser('sub') userId: number,
        @Param('id', ParseIntPipe) conversationId: number,
        @Body('title') title: string,
    ): Promise<IApiResponse<ChatConversation>> {
        return this._chatService.renameConversation(userId, conversationId, title);
    }

    @Delete('conversations/:id')
    async deleteConversationById(
        @CurrentUser('sub') userId: number,
        @Param('id', ParseIntPipe) conversationId: number,
    ): Promise<IApiResponse<{ success: boolean }>> {
        return this._chatService.deleteConversation(userId, conversationId);
    }
}
