import { JournalAnalyticsService } from './journal-analytics.service';
import { createContentHash } from 'src/core/utility/implementation/content-hash';

describe('JournalAnalyticsService', () => {
    beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-12-20T02:00:00Z')));
    afterEach(() => jest.useRealTimers());

    it('counts distinct entries, local dates and multi-label analysis coverage', async () => {
        const content = {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ text: 'A short reflection' }] }],
        };
        const contentHash = createContentHash('A short reflection');
        const findMany = jest.fn().mockResolvedValue([
            {
                createdAt: new Date('2026-12-20T01:00:00Z'),
                content,
                entryAnalyses: [
                    { contentHash, themes: ['work', 'work'], emotionalTone: ['hope', 'calmness'] },
                ],
            },
            {
                createdAt: new Date('2026-12-19T09:00:00Z'),
                content,
                entryAnalyses: [{ contentHash: 'stale', themes: ['family'], emotionalTone: ['sadness'] }],
            },
            {
                createdAt: new Date('2026-12-18T15:00:00Z'),
                content,
                entryAnalyses: [{ contentHash, themes: ['work'], emotionalTone: ['hope'] }],
            },
        ]);
        const service = new JournalAnalyticsService({ journal: { findMany } } as any);
        const result = await service.getAnalytics(12, 7, 'America/New_York');
        expect(result.end).toBe('2026-12-19');
        expect(result.statistics).toEqual({
            totalEntries: 3,
            analyzedEntries: 2,
            activeDays: 2,
            currentStreak: 2,
            longestStreak: 2,
        });
        expect(result.dailyActivity.at(-1)).toEqual({ date: '2026-12-19', entries: 2, words: 6 });
        expect(result.themes).toEqual([{ name: 'work', count: 2, frequency: 1 }]);
        expect(result.emotions.find((item) => item.name === 'calmness')?.frequency).toBe(0.5);
        expect(findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: expect.objectContaining({ userId: 12, isDeleted: false }) }),
        );
    });

    it('returns zero-filled dates for an empty period', async () => {
        const service = new JournalAnalyticsService({
            journal: { findMany: jest.fn().mockResolvedValue([]) },
        } as any);
        const result = await service.getAnalytics(1, 30, 'UTC');
        expect(result.dailyActivity).toHaveLength(30);
        expect(result.dailyActivity.every((day) => day.entries === 0)).toBe(true);
        expect(result.statistics.currentStreak).toBe(0);
        expect(result.emotions).toEqual([]);
        await expect(service.getAnalytics(1, 30, 'invalid')).rejects.toThrow('Invalid timezone');
    });

    it('rejects a missing or invalid user identity before querying journals', async () => {
        const findMany = jest.fn();
        const service = new JournalAnalyticsService({ journal: { findMany } } as any);
        for (const userId of [NaN, 0, -1, 1.5]) {
            await expect(service.getAnalytics(userId, 30, 'UTC')).rejects.toMatchObject({ status: 401 });
        }
        expect(findMany).not.toHaveBeenCalled();
    });
});
