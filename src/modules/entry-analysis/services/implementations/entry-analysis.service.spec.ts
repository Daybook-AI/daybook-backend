import { InternalServerErrorException } from '@nestjs/common';
import { EntryAnalysisService } from './entry-analysis.service';

const analysis = {
    summary: 'I walked after work.',
    themes: ['work'],
    emotionalTone: [],
    reflection: 'I wanted to spend some time outside.',
    suggestedActions: [],
};

function setup(content: string, text = 'I walked after work.') {
    const generate = jest.fn().mockResolvedValue({
        content, model: 'selected:free', inputTokens: 20, outputTokens: 30,
    });
    const create = jest.fn().mockImplementation(async data => ({ ...data, id: 8, createdAt: new Date() }));
    const evaluateEligibility = jest.fn().mockResolvedValue({ eligible: false });
    const dependencies = [
        { generate },
        { findOneByJournalId: async () => ({ id: 3, content: { text } }) },
        { findOneByJournalId: async () => null, create },
        {},
        { evaluateEligibility },
        {},
    ] as unknown as ConstructorParameters<typeof EntryAnalysisService>;
    return { service: new EntryAnalysisService(...dependencies), generate, create, evaluateEligibility };
}

describe('Journal analysis completion', () => {
    it('rejects analysis of a journal outside the authenticated account', async () => {
        const findOneByJournalId = jest.fn().mockResolvedValue(null);
        const generate = jest.fn();
        const create = jest.fn();
        const dependencies = [
            { generate }, { findOneByJournalId }, { create }, {}, {}, {},
        ] as unknown as ConstructorParameters<typeof EntryAnalysisService>;
        const service = new EntryAnalysisService(...dependencies);
        await expect(service.generateAnalysis(3, 12)).rejects.toMatchObject({ status: 404 });
        expect(findOneByJournalId).toHaveBeenCalledWith(3, 12);
        expect(generate).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
    });

    it.each(['', '  \n\t '])('returns no analysis for a blank body without calling AI or saving: %s', async text => {
        const { service, generate, create } = setup('', text);
        const response = await service.generateAnalysis(3, 7);
        expect(response.data).toBeUndefined();
        expect(generate).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
    });

    it('requests a complete analysis and persists the resolved model once', async () => {
        const { service, generate, create, evaluateEligibility } = setup(JSON.stringify(analysis));
        const result = await service.generateAnalysis(3, 7);
        expect(generate).toHaveBeenCalledWith(expect.objectContaining({
            stream: false, options: expect.objectContaining({ usageOperation: 'journal.analysis' }),
        }));
        expect(create).toHaveBeenCalledTimes(1);
        expect(create).toHaveBeenCalledWith(expect.objectContaining({ ...analysis, aiModel: 'selected:free' }));
        expect(result.data?.analytics).toMatchObject({ model: 'selected:free', totalTokens: 50 });
        expect(evaluateEligibility).toHaveBeenCalledTimes(1);
    });

    it.each([
        'invalid JSON',
        '{"summary":"incomplete"}',
        JSON.stringify({ ...analysis, themes: ['unknown-theme'] }),
        JSON.stringify({ ...analysis, emotionalTone: ['unknown-tone'] }),
        JSON.stringify({ ...analysis, suggestedActions: [null] }),
        JSON.stringify({ ...analysis, reflection: ' ' }),
    ])('rejects unusable content before saving or scheduling insights: %s', async content => {
        const { service, create, evaluateEligibility } = setup(content);
        await expect(service.generateAnalysis(3, 7)).rejects.toBeInstanceOf(InternalServerErrorException);
        expect(create).not.toHaveBeenCalled();
        expect(evaluateEligibility).not.toHaveBeenCalled();
    });
});
