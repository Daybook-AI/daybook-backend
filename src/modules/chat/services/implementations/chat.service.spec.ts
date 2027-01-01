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
    const setGeneratedTitleIfNew = jest.fn().mockImplementation(async (id, title) => ({ ...conversation, title }));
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
    const ai = { generate, generateStream: undefined as undefined | (() => AsyncIterable<any>) };
    const getEntryAnalysisByTagsAndUserId = jest.fn().mockResolvedValue([]);
    const findByIdAndUserId = jest.fn().mockResolvedValue(conversation);
    const dependencies = [
        { get: () => undefined },
        { create: async () => conversation, findByIdAndUserId, updateById, setGeneratedTitleIfNew },
        { create, findRecentByConversationId, findMatchingOlderMessages: async () => [] },
        ai,
        { updateSummary: async () => {} },
        { getAllFacts: async () => [] },
        { get: async () => null, set },
        { getEntryAnalysisByTagsAndUserId },
    ] as unknown as ConstructorParameters<typeof ChatService>;
    return { service: new ChatService(...dependencies), generate, ai, updateById, setGeneratedTitleIfNew, findRecentByConversationId,
        set, getEntryAnalysisByTagsAndUserId, findByIdAndUserId, create };
}

describe('ChatService', () => {
    it('rejects a foreign conversation before accessing messages or calling AI', async () => {
        const { service, findByIdAndUserId, create, generate, findRecentByConversationId } = setup();
        findByIdAndUserId.mockResolvedValue(null);
        await expect(service.getConversation(12, 21)).rejects.toMatchObject({ status: 404 });
        await expect(service.sendMessage(12, 'Hello', 21)).rejects.toMatchObject({ status: 404 });
        await expect(service.sendMessageStream(12, 'Hello', 21, () => {})).rejects.toMatchObject({ status: 404 });
        await expect(service.renameConversation(12, 21, 'New title')).rejects.toMatchObject({ status: 404 });
        await expect(service.deleteConversation(12, 21)).rejects.toMatchObject({ status: 404 });
        expect(findByIdAndUserId).toHaveBeenCalledWith(21, 12);
        expect(create).not.toHaveBeenCalled();
        expect(generate).not.toHaveBeenCalled();
        expect(findRecentByConversationId).not.toHaveBeenCalled();
    });

    it.each([
        ['new greeting', 'New Chat', 'Hello', 3],
        ['existing follow-up', 'Study plan', 'What next?', 2],
        ['repeated message', 'Study plan', 'Hello', 2],
        ['journal question', 'Study plan', 'How was my week?', 2],
    ])('counts provider calls for %s', async (_case, title, content, expected) => {
        const { service, generate } = setup(title);
        generate.mockImplementation(async request => {
            switch (request.options.usageOperation) {
                case 'chat.tags': return { content: '{"tags":[]}' };
                case 'chat.title': return { content: 'Generated title' };
                default: return { content: 'A reply.', model: 'fixture' };
            }
        });
        await service.sendMessageStream(7, content, 21, () => {});
        expect(generate).toHaveBeenCalledTimes(expected as number);
        expect(generate.mock.calls.map(([request]) => request.options.usageOperation)).toEqual(
            title === 'New Chat' ? ['chat.tags', 'chat.reply', 'chat.title'] : ['chat.tags', 'chat.reply'],
        );
    });

    it('completes the reply before emitting the generated title', async () => {
        const { service, generate, ai } = setup();
        ai.generateStream = async function* () {
            yield { type: 'delta', text: 'Start with ' };
            yield { type: 'delta', text: 'practice.' };
            yield { type: 'done', model: 'fixture' };
        };
        let finishTitle!: (value: { content: string; model: string }) => void;
        let titleStarted!: () => void;
        const started = new Promise<void>(resolve => { titleStarted = resolve; });
        generate
            .mockResolvedValueOnce({ content: '{"tags":[]}' })
            .mockImplementationOnce(() => {
                titleStarted();
                return new Promise(resolve => { finishTitle = resolve; });
            });
        const events: string[] = [];
        const running = service.sendMessageStream(7, 'Help me study.', null, event => events.push(event.event));
        await started;
        expect(events).toEqual(['meta', 'delta', 'delta', 'done']);
        finishTitle({ content: 'Study Practice', model: 'fixture' });
        await running;
        expect(events).toEqual(['meta', 'delta', 'delta', 'done', 'title']);
        expect(generate.mock.calls[1][0].options.usageOperation).toBe('chat.title');
    });

    it('does not emit a generated title when a concurrent rename wins', async () => {
        const { service, generate, setGeneratedTitleIfNew } = setup();
        setGeneratedTitleIfNew.mockResolvedValueOnce(null);
        generate.mockResolvedValueOnce({ content: '{"tags":[]}' })
            .mockResolvedValueOnce({ content: 'A reply.', model: 'fixture' })
            .mockResolvedValueOnce({ content: 'Generated', model: 'fixture' });
        const events: string[] = [];
        await service.sendMessageStream(7, 'Hello', null, event => events.push(event.event));
        expect(setGeneratedTitleIfNew).toHaveBeenCalledWith(21, 'Generated');
        expect(events).toEqual(['meta', 'delta', 'done']);
    });

    it('does not save a reply after cancellation', async () => {
        const { service, generate, setGeneratedTitleIfNew } = setup();
        const controller = new AbortController();
        generate.mockResolvedValueOnce({ content: '{"tags":[]}' })
            .mockImplementationOnce(async () => {
                controller.abort();
                return { content: 'Partial reply', model: 'fixture' };
            });
        const events: string[] = [];
        await service.sendMessageStream(7, 'Hello', null, event => events.push(event.event), controller.signal);
        expect(events).not.toContain('done');
        expect(setGeneratedTitleIfNew).not.toHaveBeenCalled();
        expect(generate).toHaveBeenCalledTimes(2);
    });

    it('reports reply completion usage before title usage is available', async () => {
        const { service, generate } = setup();
        generate.mockResolvedValueOnce({ content: '{"tags":[]}', inputTokens: 10, outputTokens: 2, usage: { totalTokens: 12 } })
            .mockResolvedValueOnce({ content: 'Reply', model: 'fixture', inputTokens: 20, outputTokens: 5, usage: { totalTokens: 25 } })
            .mockResolvedValueOnce({ content: 'Title', model: 'fixture', inputTokens: 8, outputTokens: 3, usage: { totalTokens: 11 } });
        let analytics: any;
        await service.sendMessageStream(7, 'Hello', null, event => {
            if (event.event === 'done') analytics = event.data.analytics;
        });
        expect(analytics).toMatchObject({ inputTokens: 30, outputTokens: 7, totalTokens: 37 });
        expect(analytics.usageByStage.map((stage: any) => stage.operation)).toEqual(['tags', 'reply']);
    });

    it('preserves an existing title during streaming without requesting a new title', async () => {
        const { service, generate, updateById } = setup('My title');
        generate.mockResolvedValueOnce({ content: '{"tags":[]}' })
            .mockResolvedValueOnce({ content: 'A reply.', model: 'fixture' });
        const events: string[] = [];
        await service.sendMessageStream(7, 'Hello', 21, event => events.push(event.event));
        expect(events).toEqual(['meta', 'delta', 'done']);
        expect(generate).toHaveBeenCalledTimes(2);
        expect(updateById).not.toHaveBeenCalled();
    });

    it('falls back to the user text when streaming title generation fails', async () => {
        const { service, generate, setGeneratedTitleIfNew } = setup();
        generate.mockResolvedValueOnce({ content: '{"tags":[]}' })
            .mockResolvedValueOnce({ content: 'A reply.', model: 'fixture' })
            .mockRejectedValueOnce(new Error('Provider unavailable'));
        const events: string[] = [];
        await service.sendMessageStream(7, 'Help me study.\nMore detail', null, event => events.push(event.event));
        expect(setGeneratedTitleIfNew).toHaveBeenCalledWith(21, 'Help me study.');
        expect(events).toEqual(['meta', 'delta', 'done', 'title']);
    });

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
