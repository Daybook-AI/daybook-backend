import { ServiceUnavailableException } from '@nestjs/common';
import { ChatRole } from 'generated/prisma/enums';
import { TAG_EXTRACTION_FORMAT } from '../../schemas/tag-extraction.schema';
import { ChatService } from './chat.service';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));

function setup(title = 'New Chat') {
    const conversation = { id: 21, userId: 7, title };
    const messages = [
        { id: 2, role: ChatRole.ASSISTANT, content: 'Try studying in short blocks.', createdAt: new Date() },
        { id: 1, role: ChatRole.USER, content: 'I only have two days left.', createdAt: new Date() },
    ];
    const updateById = jest.fn().mockImplementation(async (id, changes) => ({ ...conversation, ...changes }));
    const create = jest.fn().mockImplementation(async (conversationId, role, content) => {
        const message = { id: messages.length + 1, role, content, createdAt: new Date() };
        messages.unshift(message);
        return message;
    });
    const findRecentByConversationId = jest.fn().mockResolvedValue(messages);
    const generate = jest.fn().mockResolvedValue({
        model: 'fixture',
        content: JSON.stringify({ message: 'Start with the most important topics.', title: 'Exam Study Plan' }),
    });
    const set = jest.fn();
    const getEntryAnalysisByTagsAndUserId = jest.fn().mockResolvedValue([]);
    const dependencies = [
        { get: () => undefined },
        { create: async () => conversation, findByIdAndUserId: async () => conversation, updateById },
        { create, findRecentByConversationId },
        { generate },
        { updateSummary: async () => {} },
        { getAllFacts: async () => [] },
        { get: async () => null, set },
        { getEntryAnalysisByTagsAndUserId },
    ] as unknown as ConstructorParameters<typeof ChatService>;
    return { service: new ChatService(...dependencies), generate, updateById, findRecentByConversationId,
        set, getEntryAnalysisByTagsAndUserId };
}

describe('ChatService', () => {
    it('uses the generated title for a new chat and looks up validated themes', async () => {
        const { service, generate, updateById, getEntryAnalysisByTagsAndUserId } = setup();
        generate.mockResolvedValueOnce({ content: '{"tags":["education"]}' });
        const response = await service.sendMessage(7, 'Help me study for exams.', null);
        expect(generate).toHaveBeenNthCalledWith(1, expect.objectContaining({
            options: expect.objectContaining({ usageOperation: 'chat.tags', responseFormat: TAG_EXTRACTION_FORMAT }),
        }));
        expect(getEntryAnalysisByTagsAndUserId).toHaveBeenCalledWith(7, ['education']);
        expect(updateById).toHaveBeenCalledWith(21, { title: 'Exam Study Plan' });
        expect(response.data.conversation.title).toBe('Exam Study Plan');
    });

    it('keeps history chronological, includes the current message once and preserves the title', async () => {
        const { service, generate, findRecentByConversationId, updateById } = setup('Existing title');
        generate.mockResolvedValueOnce({ content: '{"tags":[]}' });
        await service.sendMessage(7, 'What should I do next?', 21);
        expect(findRecentByConversationId).toHaveBeenCalledWith(21, 20);
        expect(generate).toHaveBeenCalledTimes(2);
        const [system, user] = generate.mock.calls[1][0].messages;
        expect(system.content).toContain('I only have two days left.');
        expect(system.content.indexOf('I only have two days left.')).toBeLessThan(
            system.content.indexOf('Try studying in short blocks.'),
        );
        expect(system.content).not.toContain('What should I do next?');
        expect(user.content).toBe('What should I do next?');
        expect(updateById).toHaveBeenCalledWith(21, { title: 'Existing title' });
    });

    it.each(['malformed JSON', 'provider unavailable'])('continues without caching failed tags on %s', async failure => {
        const { service, generate, set, getEntryAnalysisByTagsAndUserId } = setup();
        if (failure === 'malformed JSON') {
            generate.mockResolvedValueOnce({ content: '{"tags":' });
        } else {
            generate.mockRejectedValueOnce(new ServiceUnavailableException());
        }
        const response = await service.sendMessage(7, 'Help me study.', null);
        expect(response.data.messages[1].content).toBe('Start with the most important topics.');
        expect(set).not.toHaveBeenCalled();
        expect(getEntryAnalysisByTagsAndUserId).not.toHaveBeenCalled();
    });
});
