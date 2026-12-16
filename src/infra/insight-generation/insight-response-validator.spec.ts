import { InsightResponseValidator } from './insight-response-validator';
import { InsightDecisionAction } from 'src/core/enums/insight.enum';
import { InsightStatus } from 'generated/prisma/enums';

describe('InsightResponseValidator', () => {
    const validCreate = {
        action: InsightDecisionAction.Create,
        targetInsightId: null,
        category: 'habits',
        title: 'Improving sleep routines',
        description:
            'Recent journal entries suggest a more consistent sleep routine.',
        reasoning:
            'The pattern appears across several distinct journal entries.',
        confidence: 0.82,
        evidence: {
            supportingJournalIds: [12, 18],
            contradictingJournalIds: [],
        },
    };

    it('accepts a valid CREATE decision with owned available evidence', async () => {
        const prisma = {
            insight: { findFirst: jest.fn() },
            journal: {
                findMany: jest.fn().mockResolvedValue([
                    { id: 12 },
                    { id: 18 },
                ]),
            },
        };
        const validator = new InsightResponseValidator(prisma as any);

        const result = await validator.validate(
            7,
            { decisions: [validCreate as any] },
            [12, 18],
        );

        expect(result.decisions).toHaveLength(1);
        expect(result.validationErrors).toEqual([]);
    });

    it('rejects evidence outside the prepared context', async () => {
        const prisma = {
            insight: { findFirst: jest.fn() },
            journal: {
                findMany: jest.fn().mockResolvedValue([
                    { id: 12 },
                    { id: 18 },
                ]),
            },
        };
        const validator = new InsightResponseValidator(prisma as any);

        const result = await validator.validate(
            7,
            {
                decisions: [
                    {
                        ...validCreate,
                        evidence: {
                            supportingJournalIds: [12, 99],
                            contradictingJournalIds: [],
                        },
                    } as any,
                ],
            },
            [12, 18],
        );

        expect(result.decisions).toHaveLength(0);
        expect(result.validationErrors).not.toEqual([]);
    });

    it('rejects evidence owned by another user', async () => {
        const prisma = {
            insight: { findFirst: jest.fn() },
            journal: {
                findMany: jest.fn().mockResolvedValue([
                    { id: 12 },
                ]),
            },
        };
        const validator = new InsightResponseValidator(prisma as any);

        const result = await validator.validate(
            7,
            { decisions: [validCreate as any] },
            [12, 18],
        );

        expect(result.decisions).toHaveLength(0);
        expect(result.validationErrors).not.toEqual([]);
    });

    it('rejects duplicate target decisions', async () => {
        const prisma = {
            insight: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 30,
                    status: InsightStatus.ACTIVE,
                }),
            },
            journal: {
                findMany: jest.fn().mockResolvedValue([
                    { id: 12 },
                    { id: 18 },
                ]),
            },
        };
        const validator = new InsightResponseValidator(prisma as any);
        const update = {
            action: InsightDecisionAction.Update,
            targetInsightId: 30,
            category: 'habits',
            title: 'Improving sleep routines',
            description:
                'New evidence materially changes the sleep pattern.',
            reasoning:
                'Recent evidence strengthens and refines the pattern.',
            confidence: 0.88,
            evidence: {
                supportingJournalIds: [12, 18],
                contradictingJournalIds: [],
            },
        };

        const result = await validator.validate(
            7,
            { decisions: [update as any, update as any] },
            [12, 18],
        );

        expect(result.decisions).toHaveLength(1);
        expect(result.validationErrors).not.toEqual([]);
    });

    it('parses valid JSON and rejects malformed JSON', () => {
        const validator = new InsightResponseValidator({} as any);

        expect(
            validator.parseJsonResponse(
                '{"decisions":[]}',
            ).decisions,
        ).toEqual([]);
        expect(() =>
            validator.parseJsonResponse('{invalid'),
        ).toThrow('INVALID_JSON');
    });
});
