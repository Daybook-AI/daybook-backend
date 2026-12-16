import { InsightContextService } from './insight-context.service';
import { InsightStatus } from 'generated/prisma/enums';

describe('InsightContextService', () => {
    it('deduplicates evidence by journal and includes active insight evidence', async () => {
        const prisma = {
            userInsightContext: {
                findUnique: jest.fn().mockResolvedValue({
                    lastAggregatedVersion: 4,
                    context: {
                        patterns: { themes: [{ name: 'work', count: 3 }] },
                        recentObservations: ['Work appeared recently'],
                    },
                }),
            },
            insight: {
                findMany: jest.fn().mockResolvedValue([
                    {
                        id: 30,
                        category: 'career',
                        title: 'Work stress pattern',
                        content: 'Recurring work stress',
                        confidence: 0.8,
                        status: InsightStatus.ACTIVE,
                        firstObservedAt: new Date('2026-01-01T00:00:00Z'),
                        lastObservedAt: new Date('2026-02-01T00:00:00Z'),
                        resolvedAt: null,
                        evidence: [{ journalId: 12 }],
                    },
                ]),
            },
            entryAnalysis: {
                findFirst: jest.fn().mockResolvedValue({ id: 25 }),
                findMany: jest.fn()
                    .mockResolvedValueOnce([
                        {
                            id: 24,
                            journalId: 12,
                            summary: 'Work stress',
                            themes: ['work', 'stress'],
                            emotionalTone: ['strained'],
                            suggestedActions: ['rest'],
                            journal: {
                                createdAt: new Date(
                                    '2026-02-01T00:00:00Z',
                                ),
                            },
                        },
                        {
                            id: 23,
                            journalId: 12,
                            summary: 'Duplicate evidence',
                            themes: ['work'],
                            emotionalTone: ['focused'],
                            suggestedActions: [],
                            journal: {
                                createdAt: new Date(
                                    '2026-01-31T00:00:00Z',
                                ),
                            },
                        },
                        {
                            id: 22,
                            journalId: 18,
                            summary: 'Different evidence',
                            themes: ['family'],
                            emotionalTone: ['calm'],
                            suggestedActions: ['connect'],
                            journal: {
                                createdAt: new Date(
                                    '2026-01-30T00:00:00Z',
                                ),
                            },
                        },
                    ]),
            },
        };
        const service = new InsightContextService(prisma as any);

        const context = await service.prepare(7, 10);

        expect(context.contextVersion).toBe(4);
        expect(context.latestAnalysisCheckpoint).toBe(25);
        expect(context.previousInsights).toHaveLength(1);
        expect(
            new Set(context.evidence.map((item) => item.journalId)).size,
        ).toBe(context.evidence.length);
        expect(
            context.evidence.some((item) => item.journalId === 12),
        ).toBe(true);
    });
});
