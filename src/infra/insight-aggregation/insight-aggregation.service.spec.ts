import { InsightAggregationService } from './insight-aggregation.service';

describe('InsightAggregationService', () => {
    it('counts emotional tones as arrays', () => {
        const repository = {} as any;
        const service = new InsightAggregationService(repository);

        const patterns = (service as any).extractPatterns([
            {
                journalId: 1,
                themes: ['work'],
                emotionalTone: ['calm', 'focused'],
                suggestedActions: [],
                journal: {
                    id: 1,
                    createdAt: new Date(),
                },
            },
        ]);

        expect(patterns.emotionalTones).toEqual([
            { name: 'calm', count: 1, frequency: 1 },
            { name: 'focused', count: 1, frequency: 1 },
        ]);
    });
});
