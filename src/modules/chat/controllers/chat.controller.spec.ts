import { NotFoundException } from '@nestjs/common';
import { ChatController } from './chat.controller';

describe('Chat streaming error responses', () => {
    const run = async (error: Error) => {
        const service = { sendMessageStream: jest.fn().mockRejectedValue(error) };
        const request = { on: jest.fn(), off: jest.fn() };
        const response = {
            setHeader: jest.fn(), flushHeaders: jest.fn(), write: jest.fn(),
            end: jest.fn(), writableEnded: false,
        };
        await new ChatController(service as any).streamMessage(
            7, { content: 'Hello', conversationId: 42 } as any, request as any, response as any,
        );
        return response.write.mock.calls.map(([chunk]) => chunk).join('');
    };

    it('hides unexpected internal errors', async () => {
        const output = await run(new Error('private database details'));
        expect(output).not.toContain('private database details');
        expect(output).toContain('Please try again');
    });

    it('preserves a safe not found response', async () => {
        expect(await run(new NotFoundException('Conversation not found'))).toContain('Conversation not found');
    });
});
