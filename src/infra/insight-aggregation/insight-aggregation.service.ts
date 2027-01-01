import { AppLogger } from 'src/core/logging/app-logger';
import { Inject, Injectable } from '@nestjs/common';
import {
    EntryAnalysisWithJournal,
    IUserInsightContextRepository,
} from 'src/core/repositories/interface/user-insight-context-repo.interface';
import { USER_INSIGHT_CONTEXT_REPOSITORY } from 'src/core/tokens/repository.token';
import { IInsightAggregationService } from './insight-aggregation-service.interface';
import {
    AggregatedInsightContext,
    AggregatedPatterns,
    AggregationResult,
    DailyActivity,
    PatternFrequency,
    PatternTrend,
} from './insight-aggregation.types';

const BATCH_SIZE = 100;
const PERIOD_DAYS = 30;
const MIN_INITIAL_ENTRIES = 10;
const MIN_PENDING_ENTRIES = 10;
const MIN_FALLBACK_ENTRIES = 5;
const MIN_AGGREGATION_INTERVAL_DAYS = 7;
const FALLBACK_INTERVAL_DAYS = 30;

@Injectable()
export class InsightAggregationService implements IInsightAggregationService {
    private readonly _logger = new AppLogger(InsightAggregationService.name);

    constructor(
        @Inject(USER_INSIGHT_CONTEXT_REPOSITORY)
        private readonly _userInsightContextRepository: IUserInsightContextRepository,
    ) {}

    async incrementPendingEntries(userId: number): Promise<void> {
        await this._userInsightContextRepository.incrementPendingEntries(userId);
    }

    async invalidateJournalContext(
        userId: number,
        journalId: number,
    ): Promise<void> {
        await this._userInsightContextRepository.invalidateJournalAnalyses(
            userId,
            journalId,
        );
        await this.aggregateUserContext(userId, true);
    }

    async maybeAggregate(userId: number): Promise<AggregationResult> {
        const context = await this._userInsightContextRepository.upsert(userId);
        const pendingEntries = context.pendingEntries;

        if (pendingEntries <= 0) {
            return { aggregated: false, reason: 'No pending entries' };
        }

        const now = new Date();

        if (!context.lastGeneratedAt) {
            if (pendingEntries < MIN_INITIAL_ENTRIES) {
                return {
                    aggregated: false,
                    reason: 'Initial entry threshold not reached',
                };
            }
            return this.aggregateUserContext(userId);
        }

        const daysSinceLastAggregation =
            this.getDaysDifference(context.lastGeneratedAt, now);

        if (
            pendingEntries >= MIN_PENDING_ENTRIES &&
            daysSinceLastAggregation >= MIN_AGGREGATION_INTERVAL_DAYS
        ) {
            return this.aggregateUserContext(userId);
        }

        if (
            pendingEntries >= MIN_FALLBACK_ENTRIES &&
            daysSinceLastAggregation >= FALLBACK_INTERVAL_DAYS
        ) {
            return this.aggregateUserContext(userId);
        }

        return {
            aggregated: false,
            reason: 'Aggregation threshold not reached',
        };
    }

    async aggregateUserContext(
        userId: number,
        forceRecalculation = false,
    ): Promise<AggregationResult> {
        const context = await this._userInsightContextRepository.upsert(userId);
        const checkpoint = context.lastGenerationCheckpoint;
        const newAnalyses =
            await this._userInsightContextRepository.findUnprocessedAnalyses(
                userId,
                checkpoint,
                BATCH_SIZE,
            );

        if (newAnalyses.length === 0 && !forceRecalculation) {
            return { aggregated: false, reason: 'No new analyses found' };
        }

        const latestAnalysisId =
            await this._userInsightContextRepository.findLatestAnalysisId(userId);
        const newCheckpoint = forceRecalculation
            ? Math.max(checkpoint, latestAnalysisId)
            : newAnalyses[newAnalyses.length - 1].id;

        const now = new Date();
        const currentPeriodStart = new Date(now);
        currentPeriodStart.setDate(
            currentPeriodStart.getDate() - PERIOD_DAYS,
        );
        const previousPeriodStart = new Date(currentPeriodStart);
        previousPeriodStart.setDate(
            previousPeriodStart.getDate() - PERIOD_DAYS,
        );

        const historicalAnalyses =
            await this._userInsightContextRepository.findAnalysesByPeriod(
                userId,
                previousPeriodStart,
                now,
            );

        const currentAnalyses = historicalAnalyses.filter(
            (analysis) => analysis.journal.createdAt >= currentPeriodStart,
        );
        const previousAnalyses = historicalAnalyses.filter(
            (analysis) => analysis.journal.createdAt < currentPeriodStart,
        );

        const currentPatterns = this.extractPatterns(currentAnalyses);
        const previousPatterns = this.extractPatterns(previousAnalyses);
        const trends = this.calculateTrends(
            currentPatterns.themes,
            previousPatterns.themes,
        );
        const dailyActivity = this.calculateDailyActivity(currentAnalyses);
        const observations = this.generateObservations(
            currentPatterns,
            trends,
        );

        const aggregatedContext: AggregatedInsightContext = {
            schemaVersion: 1,
            period: {
                start: currentPeriodStart.toISOString(),
                end: now.toISOString(),
            },
            statistics: {
                totalEntries: new Set(
                    currentAnalyses.map((analysis) => analysis.journalId),
                ).size,
                analyzedEntries: currentAnalyses.length,
            },
            patterns: currentPatterns,
            trends: { themes: trends },
            dailyActivity,
            recentObservations: observations,
            generatedAt: now.toISOString(),
        };

        const updatedContext =
            await this._userInsightContextRepository.updateAggregation(
                userId,
                {
                    context: aggregatedContext,
                    checkpoint: newCheckpoint,
                    processedEntries: forceRecalculation
                        ? 0
                        : newAnalyses.length,
                    generatedAt: now,
                },
            );

        this._logger.log(
            `Successfully aggregated ${newAnalyses.length} entries for user ${userId}`,
        );

        return {
            aggregated: true,
            reason: 'Aggregation completed successfully',
            processedEntries: newAnalyses.length,
            checkpoint: newCheckpoint,
            version: updatedContext.lastAggregatedVersion,
        };
    }

    private extractPatterns(
        analyses: EntryAnalysisWithJournal[],
    ): AggregatedPatterns {
        const themes: string[] = [];
        const emotionalTones: string[] = [];
        const suggestedActions: string[] = [];

        for (const analysis of analyses) {
            if (Array.isArray(analysis.themes)) {
                themes.push(...analysis.themes);
            }
            if (Array.isArray(analysis.emotionalTone)) {
                emotionalTones.push(...analysis.emotionalTone);
            }
            if (Array.isArray(analysis.suggestedActions)) {
                suggestedActions.push(...analysis.suggestedActions);
            }
        }

        return {
            themes: this.countPatterns(themes, analyses.length),
            emotionalTones: this.countPatterns(
                emotionalTones,
                analyses.length,
            ),
            suggestedActions: this.countPatterns(
                suggestedActions,
                analyses.length,
            ),
        };
    }

    private countPatterns(
        values: string[],
        totalEntries: number,
    ): PatternFrequency[] {
        const counts = new Map<string, number>();

        for (const value of values) {
            if (typeof value !== 'string') {
                continue;
            }

            const normalized = value
                .trim()
                .toLowerCase()
                .replace(/\s+/g, ' ');

            if (!normalized) {
                continue;
            }

            counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
        }

        return Array.from(counts.entries())
            .map(([name, count]) => ({
                name,
                count,
                frequency:
                    totalEntries > 0
                        ? Number((count / totalEntries).toFixed(2))
                        : 0,
            }))
            .sort((a, b) => b.count - a.count);
    }

    private calculateTrends(
        current: PatternFrequency[],
        previous: PatternFrequency[],
    ): PatternTrend[] {
        const previousMap = new Map(
            previous.map((pattern) => [pattern.name, pattern.count]),
        );

        return current.map((pattern) => {
            const previousCount = previousMap.get(pattern.name) ?? 0;
            let direction: PatternTrend['direction'];

            if (previousCount === 0) {
                direction = 'new';
            } else if (pattern.count > previousCount) {
                direction = 'increasing';
            } else if (pattern.count < previousCount) {
                direction = 'decreasing';
            } else {
                direction = 'stable';
            }

            return {
                name: pattern.name,
                currentCount: pattern.count,
                previousCount,
                direction,
            };
        });
    }

    private calculateDailyActivity(
        analyses: EntryAnalysisWithJournal[],
    ): DailyActivity[] {
        const activity = new Map<string, Set<number>>();

        for (const analysis of analyses) {
            const date = analysis.journal.createdAt
                .toISOString()
                .split('T')[0];
            if (!activity.has(date)) {
                activity.set(date, new Set<number>());
            }
            activity.get(date)!.add(analysis.journalId);
        }

        return Array.from(activity.entries())
            .map(([date, entries]) => ({ date, entries: entries.size }))
            .sort((a, b) => a.date.localeCompare(b.date));
    }

    private generateObservations(
        patterns: AggregatedPatterns,
        trends: PatternTrend[],
    ): string[] {
        const observations: string[] = [];

        for (const theme of patterns.themes.slice(0, 3)) {
            observations.push(
                `"${theme.name}" appeared ${theme.count} times in the analyzed entries.`,
            );
        }

        for (const trend of trends) {
            if (trend.direction === 'increasing') {
                observations.push(
                    `"${trend.name}" appeared more frequently than in the previous period.`,
                );
            }
            if (trend.direction === 'decreasing') {
                observations.push(
                    `"${trend.name}" appeared less frequently than in the previous period.`,
                );
            }
        }

        return observations.slice(0, 10);
    }

    private getDaysDifference(start: Date, end: Date): number {
        return (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);
    }
}
