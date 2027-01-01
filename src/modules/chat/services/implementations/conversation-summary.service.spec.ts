import { ConversationSummaryService } from './conversation-summary.service';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));

describe('ConversationSummaryService AI calls', () => {
    it.each([
        [20, 0, 0],
        [21, 0, 1],
        [21, 1600, 2],
    ])('handles %i pending messages and %i existing characters', async (count, length, calls) => {
        const generate = jest.fn().mockImplementation(async request => ({
            content: request.options.usageOperation === 'chat.summary.compress' ? 'Compact note' : 'New note',
        }));
        const conversations = {
            findById: async () => ({ summary: 'x'.repeat(length), summaryVersion: 0, summaryThroughMessageId: null }),
            updateSummaryIfVersionMatches: async () => true,
        };
        const messages = { findAfterMessageId: async () => Array.from({ length: count }, (_, i) => ({
            id: i + 1, role: 'USER', content: 'Message',
        })) };
        const service = new ConversationSummaryService(...[
            { get: () => undefined }, conversations, messages, { generate },
        ] as unknown as ConstructorParameters<typeof ConversationSummaryService>);
        await service.updateSummary(1);
        expect(generate).toHaveBeenCalledTimes(calls);
        expect(generate.mock.calls.map(([request]) => request.options.usageOperation)).toEqual(
            calls === 0 ? [] : calls === 1 ? ['chat.summary.update'] : ['chat.summary.update', 'chat.summary.compress'],
        );
    });
});
