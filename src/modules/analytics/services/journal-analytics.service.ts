import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { ANALYSIS_THEMES, EMOTIONAL_TONES } from 'src/core/common/analysis-taxonamy';
import { extractJournalAnalysisText } from 'src/core/utility/implementation/journal-text-extractor';
import { createContentHash } from 'src/core/utility/implementation/content-hash';
import { ErrorMessagesEnum } from 'src/core/enums/errors.enum';

type Pattern = { name: string; count: number; frequency: number };
type Analysis = { themes: string[]; emotionalTone: string[] };

const DAY_MS = 86_400_000;
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const shiftDay = (day: string, offset: number) => dateKey(new Date(Date.parse(day) + offset * DAY_MS));

function labels(values: string[], taxonomy: readonly string[]): string[] {
    return [...new Set(values.map((value) => value.trim().toLowerCase()))].filter((value) =>
        taxonomy.includes(value),
    );
}

function frequencies(analyses: Analysis[], key: keyof Analysis): Pattern[] {
    const counts = new Map<string, number>();
    for (const analysis of analyses) {
        for (const name of analysis[key]) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts, ([name, count]) => ({ name, count, frequency: count / analyses.length })).sort(
        (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
}

@Injectable()
export class JournalAnalyticsService {
    constructor(private readonly prisma: PrismaService) {}

    async getAnalytics(userId: number, days: number, timezone: string) {
        if (!Number.isSafeInteger(userId) || userId <= 0) {
            throw new UnauthorizedException(ErrorMessagesEnum.InvalidAccessToken);
        }
        if (![7, 30, 90].includes(days)) throw new BadRequestException('Days must be 7, 30 or 90.');
        let formatter: Intl.DateTimeFormat;
        try {
            formatter = new Intl.DateTimeFormat('en-CA', {
                timeZone: timezone,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            });
        } catch {
            throw new BadRequestException('Invalid timezone.');
        }
        const localDay = (date: Date) => {
            const parts = formatter.formatToParts(date);
            return ['year', 'month', 'day']
                .map((type) => parts.find((part) => part.type === type)?.value)
                .join('-');
        };
        const end = localDay(new Date());
        const start = shiftDay(end, 1 - days);
        const previousStart = shiftDay(start, -days);
        // The extra UTC day covers every timezone offset. Local dates are filtered below.
        const journals = await this.prisma.journal.findMany({
            where: {
                userId,
                isDeleted: false,
                createdAt: { gte: new Date(shiftDay(previousStart, -1)), lt: new Date(shiftDay(end, 2)) },
            },
            select: {
                createdAt: true,
                content: true,
                entryAnalyses: {
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                    select: { themes: true, emotionalTone: true, contentHash: true },
                },
            },
        });
        const rows = journals.map((journal) => {
            const text = extractJournalAnalysisText(journal.content);
            const matching = journal.entryAnalyses.find(
                (analysis) => analysis.contentHash === createContentHash(text),
            );
            return {
                day: localDay(journal.createdAt),
                words: text.split(/\s+/).filter(Boolean).length,
                analysis: matching
                    ? {
                          themes: labels(matching.themes, ANALYSIS_THEMES),
                          emotionalTone: labels(matching.emotionalTone, EMOTIONAL_TONES),
                      }
                    : null,
            };
        });
        const current = rows.filter((row) => row.day >= start && row.day <= end);
        const previous = rows.filter((row) => row.day >= previousStart && row.day < start);
        const analyzed = current.flatMap((row) => (row.analysis ? [row.analysis] : []));
        const previousAnalyzed = previous.flatMap((row) => (row.analysis ? [row.analysis] : []));
        const themes = frequencies(analyzed, 'themes');
        const emotions = frequencies(analyzed, 'emotionalTone');
        const lastThemes = frequencies(previousAnalyzed, 'themes');
        const dailyActivity = Array.from({ length: days }, (_, index) => {
            const date = shiftDay(start, index);
            const entries = current.filter((row) => row.day === date);
            return { date, entries: entries.length, words: entries.reduce((sum, row) => sum + row.words, 0) };
        });
        let longestStreak = 0;
        let currentStreak = 0;
        for (const day of dailyActivity) {
            currentStreak = day.entries ? currentStreak + 1 : 0;
            longestStreak = Math.max(longestStreak, currentStreak);
        }
        // A streak remains current until today's local day ends.
        if (!dailyActivity.at(-1)?.entries) {
            for (let i = dailyActivity.length - 2; i >= 0 && dailyActivity[i].entries; i--) currentStreak++;
        }
        const weekly = Array.from({ length: Math.ceil(days / 7) }, (_, index) => {
            const date = shiftDay(start, index * 7);
            const until = shiftDay(date, 7);
            const entries = current.filter((row) => row.day >= date && row.day < until);
            const analyses = entries.flatMap((row) => (row.analysis ? [row.analysis] : []));
            return {
                date,
                entries: entries.length,
                words: entries.reduce((sum, row) => sum + row.words, 0),
                analyzedEntries: analyses.length,
                emotions: frequencies(analyses, 'emotionalTone'),
            };
        });
        const themeTrends = [...new Set([...themes, ...lastThemes].map((item) => item.name))]
            .map((name) => ({
                name,
                current: themes.find((item) => item.name === name)?.frequency ?? 0,
                previous: lastThemes.find((item) => item.name === name)?.frequency ?? 0,
            }))
            .sort((a, b) => Math.max(b.current, b.previous) - Math.max(a.current, a.previous));
        const relationships = themes.slice(0, 5).flatMap((theme) =>
            emotions.slice(0, 5).map((emotion) => ({
                theme: theme.name,
                emotion: emotion.name,
                count: analyzed.filter(
                    (analysis) =>
                        analysis.themes.includes(theme.name) && analysis.emotionalTone.includes(emotion.name),
                ).length,
            })),
        );
        return {
            start,
            end,
            previousAnalyzedEntries: previousAnalyzed.length,
            statistics: {
                totalEntries: current.length,
                analyzedEntries: analyzed.length,
                activeDays: dailyActivity.filter((day) => day.entries).length,
                currentStreak,
                longestStreak,
            },
            dailyActivity,
            themes,
            emotions,
            weekly,
            themeTrends,
            relationships,
        };
    }
}
