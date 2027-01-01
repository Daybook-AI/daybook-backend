import { Inject, Injectable } from '@nestjs/common';
import { IUserInsightContextRepository } from 'src/core/repositories/interface/user-insight-context-repo.interface';
import { USER_INSIGHT_CONTEXT_REPOSITORY } from 'src/core/tokens/repository.token';
import {
    DEFAULT_INSIGHT_MILESTONE_CONFIG,
    InsightMilestoneConfig,
} from './insight-milestone.config';
import {
    InsightEligibilityReason,
    InsightEligibilityStatus,
    InsightGenerationReservationReason,
    InsightGenerationTriggerReason,
} from 'src/core/enums/insight.enum';
import { IInsightMilestoneService } from './insight-milestone.interface';
import {
    InsightEligibilityResult,
    InsightEligibilitySnapshot,
    InsightGenerationReservationResult,
} from './insight-milestone.types';

@Injectable()
export class InsightMilestoneService implements IInsightMilestoneService {
    constructor(
        @Inject(USER_INSIGHT_CONTEXT_REPOSITORY)
        private readonly repository: IUserInsightContextRepository,
    ) {}

    async evaluateEligibility(
        userId: number,
        triggerReason: InsightGenerationTriggerReason,
    ): Promise<InsightEligibilityResult> {
        const config = this.getConfig();
        const recoveryCutoff = new Date(
            Date.now() - config.stuckRunRecoveryMinutes * 60 * 1000,
        );
        await this.repository.recoverExpiredRuns(recoveryCutoff);

        const activeRun = await this.repository.findActiveGeneration(userId);
        if (activeRun) {
            return this.buildResult(
                InsightEligibilityStatus.AlreadyActive,
                false,
                InsightEligibilityReason.GenerationAlreadyActive,
                this.emptySnapshot(),
            );
        }

        const latestCompleted =
            await this.repository.findLatestCompletedGeneration(userId);
        const checkpoint =
            latestCompleted?.outputCheckpoint ??
            0;
        const metrics = await this.repository.getMilestoneMetrics(
            userId,
            checkpoint,
        );

        const snapshot: InsightEligibilitySnapshot = {
            isInitialGeneration: latestCompleted === null,
            latestSuccessfulGenerationAt:
                latestCompleted?.completedAt ?? null,
            latestSuccessfulGenerationCheckpoint: checkpoint,
            latestAnalysisCheckpoint:
                metrics.latestAnalysisCheckpoint,
            newEntryCount: metrics.newAnalysisCount,
            distinctJournalingDays: metrics.distinctJournalingDays,
            distinctNewJournalingDays:
                metrics.distinctNewJournalingDays,
            elapsedJournalingDays: metrics.elapsedJournalingDays,
            earliestJournalAt: metrics.earliestJournalAt,
            meaningfulContextChanged: false,
            contextChangeScore: 0,
        };

        if (!latestCompleted) {
            if (metrics.initialAnalysisCount < config.minimumInitialEntries) {
                return this.buildResult(
                    InsightEligibilityStatus.NotEligible,
                    false,
                    InsightEligibilityReason.InitialEntriesInsufficient,
                    snapshot,
                );
            }
            if (
                metrics.elapsedJournalingDays <
                config.minimumInitialJournalingDays
            ) {
                return this.buildResult(
                    InsightEligibilityStatus.NotEligible,
                    false,
                    InsightEligibilityReason.InitialDurationInsufficient,
                    snapshot,
                );
            }
            if (
                metrics.distinctJournalingDays <
                config.minimumInitialDistinctDays
            ) {
                return this.buildResult(
                    InsightEligibilityStatus.NotEligible,
                    false,
                    InsightEligibilityReason.InitialDistinctDaysInsufficient,
                    snapshot,
                );
            }
            if (
                !this.hasMeaningfulInitialContext(
                    metrics.initialAnalyses,
                    metrics.initialAnalysisCount,
                )
            ) {
                return this.buildResult(
                    InsightEligibilityStatus.NotEligible,
                    false,
                    InsightEligibilityReason.InitialContextQualityInsufficient,
                    snapshot,
                );
            }

            return this.buildResult(
                InsightEligibilityStatus.Eligible,
                true,
                InsightEligibilityReason.InitialThresholdMet,
                snapshot,
            );
        }

        const completedAt = latestCompleted.completedAt;
        if (!completedAt) {
            return this.buildResult(
                InsightEligibilityStatus.NotEligible,
                false,
                InsightEligibilityReason.MinimumIntervalNotMet,
                snapshot,
            );
        }

        const elapsedSinceSuccess =
            (Date.now() - completedAt.getTime()) /
            (1000 * 60 * 60 * 24);
        if (
            elapsedSinceSuccess <
            config.minimumDaysBetweenGenerations
        ) {
            return this.buildResult(
                InsightEligibilityStatus.NotEligible,
                false,
                InsightEligibilityReason.MinimumIntervalNotMet,
                snapshot,
            );
        }
        if (
            metrics.newAnalysisCount <
            config.minimumSubsequentEntries
        ) {
            return this.buildResult(
                InsightEligibilityStatus.NotEligible,
                false,
                InsightEligibilityReason.NewEntriesInsufficient,
                snapshot,
            );
        }
        if (
            metrics.distinctNewJournalingDays <
            config.minimumSubsequentDistinctDays
        ) {
            return this.buildResult(
                InsightEligibilityStatus.NotEligible,
                false,
                InsightEligibilityReason.DistinctDaysInsufficient,
                snapshot,
            );
        }

        const contextChange =
            this.calculateContextChange(
                metrics.currentAnalyses,
                metrics.previousAnalyses,
            );
        const newThemeNames =
            this.getNewThemeNames(
                metrics.currentAnalyses,
                metrics.previousAnalyses,
            );
        snapshot.contextChangeScore = contextChange;
        snapshot.meaningfulContextChanged =
            contextChange >=
                config.meaningfulContextChangeThreshold ||
            newThemeNames.length >=
                config.minimumMeaningfulNewThemes;

        if (!snapshot.meaningfulContextChanged) {
            return this.buildResult(
                InsightEligibilityStatus.NotEligible,
                false,
                InsightEligibilityReason.NoMeaningfulContextChange,
                snapshot,
            );
        }

        return this.buildResult(
            InsightEligibilityStatus.Eligible,
            true,
            InsightEligibilityReason.SubsequentThresholdMet,
            snapshot,
        );
    }

    async reserveGeneration(
        userId: number,
        eligibility: InsightEligibilityResult,
        triggerReason: InsightGenerationTriggerReason,
    ): Promise<InsightGenerationReservationResult> {
        if (!eligibility.eligible) {
            return {
                reserved: false,
                runId: null,
                reasonCode: InsightGenerationReservationReason.NotEligible,
            };
        }

        return this.repository.reserveGeneration(
            userId,
            eligibility.snapshot.latestSuccessfulGenerationCheckpoint,
            triggerReason,
            eligibility.snapshot.latestAnalysisCheckpoint,
        );
    }

    async recoverExpiredRuns(cutoff: Date): Promise<number> {
        return this.repository.recoverExpiredRuns(cutoff);
    }

    private getConfig(): InsightMilestoneConfig {
        const numberFromConfig = (
            key: string,
            fallback: number,
        ): number => {
            const value = process.env[key];
            if (typeof value === 'string' && value.trim()) {
                const parsed = Number(value);
                return Number.isFinite(parsed) ? parsed : fallback;
            }
            return fallback;
        };

        return {
            minimumInitialEntries: numberFromConfig(
                'INSIGHT_MIN_INITIAL_ENTRIES',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.minimumInitialEntries,
            ),
            minimumInitialJournalingDays: numberFromConfig(
                'INSIGHT_MIN_INITIAL_JOURNALING_DAYS',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.minimumInitialJournalingDays,
            ),
            minimumInitialDistinctDays: numberFromConfig(
                'INSIGHT_MIN_INITIAL_DISTINCT_DAYS',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.minimumInitialDistinctDays,
            ),
            minimumSubsequentEntries: numberFromConfig(
                'INSIGHT_MIN_SUBSEQUENT_ENTRIES',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.minimumSubsequentEntries,
            ),
            minimumSubsequentDistinctDays: numberFromConfig(
                'INSIGHT_MIN_SUBSEQUENT_DISTINCT_DAYS',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.minimumSubsequentDistinctDays,
            ),
            minimumDaysBetweenGenerations: numberFromConfig(
                'INSIGHT_MIN_DAYS_BETWEEN_GENERATIONS',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.minimumDaysBetweenGenerations,
            ),
            meaningfulContextChangeThreshold: numberFromConfig(
                'INSIGHT_MEANINGFUL_CHANGE_THRESHOLD',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.meaningfulContextChangeThreshold,
            ),
            minimumMeaningfulNewThemes: numberFromConfig(
                'INSIGHT_MIN_NEW_THEMES',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.minimumMeaningfulNewThemes,
            ),
            leaseDurationMinutes: numberFromConfig(
                'INSIGHT_RUN_LEASE_MINUTES',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.leaseDurationMinutes,
            ),
            stuckRunRecoveryMinutes: numberFromConfig(
                'INSIGHT_STUCK_RUN_RECOVERY_MINUTES',
                DEFAULT_INSIGHT_MILESTONE_CONFIG.stuckRunRecoveryMinutes,
            ),
        };
    }

    private hasMeaningfulInitialContext(
        analyses: Array<{
            themes: string[];
            emotionalTone: string[];
            suggestedActions: string[];
        }>,
        distinctAnalysisCount: number,
    ): boolean {
        const themes = this.collectValues(analyses, 'themes');
        const tones = this.collectValues(analyses, 'emotionalTone');
        if (themes.size >= 2 || tones.size >= 2) {
            return true;
        }
        return distinctAnalysisCount >= 5;
    }

    private calculateContextChange(
        currentAnalyses: Array<{
            themes: string[];
            emotionalTone: string[];
            suggestedActions: string[];
        }>,
        previousAnalyses: Array<{
            themes: string[];
            emotionalTone: string[];
            suggestedActions: string[];
        }>,
    ): number {
        const currentThemes = this.collectValues(
            currentAnalyses,
            'themes',
        );
        const previousThemes = this.collectValues(
            previousAnalyses,
            'themes',
        );
        const currentTones = this.collectValues(
            currentAnalyses,
            'emotionalTone',
        );
        const previousTones = this.collectValues(
            previousAnalyses,
            'emotionalTone',
        );
        const currentActions = this.collectValues(
            currentAnalyses,
            'suggestedActions',
        );
        const previousActions = this.collectValues(
            previousAnalyses,
            'suggestedActions',
        );

        const newThemeCount = [...currentThemes].filter(
            (theme) => !previousThemes.has(theme),
        ).length;
        const themeDenominator = Math.max(
            1,
            currentThemes.size + previousThemes.size,
        );
        const newThemeRatio = newThemeCount / themeDenominator;

        const toneChange =
            this.symmetricDifferenceSize(currentTones, previousTones) /
            Math.max(1, currentTones.size + previousTones.size);
        const actionChange =
            this.symmetricDifferenceSize(
                currentActions,
                previousActions,
            ) /
            Math.max(1, currentActions.size + previousActions.size);

        return (
            newThemeRatio * 0.4 +
            toneChange * 0.2 +
            actionChange * 0.1 +
            this.frequencyChange(currentAnalyses, previousAnalyses) *
                0.3
        );
    }

    private getNewThemeNames(
        currentAnalyses: Array<{ themes: string[] }>,
        previousAnalyses: Array<{ themes: string[] }>,
    ): string[] {
        const current = this.collectValues(currentAnalyses, 'themes');
        const previous = this.collectValues(previousAnalyses, 'themes');
        return [...current].filter((theme) => !previous.has(theme));
    }

    private collectValues(
        analyses: Array<{
            themes?: unknown;
            emotionalTone?: unknown;
            suggestedActions?: unknown;
        }>,
        key: 'themes' | 'emotionalTone' | 'suggestedActions',
    ): Set<string> {
        const values = new Set<string>();
        for (const analysis of analyses) {
            const items = analysis[key];
            if (!Array.isArray(items)) {
                continue;
            }
            for (const item of items) {
                if (typeof item === 'string' && item.trim()) {
                    values.add(item.trim().toLowerCase());
                }
            }
        }
        return values;
    }

    private symmetricDifferenceSize(
        left: Set<string>,
        right: Set<string>,
    ): number {
        let count = 0;
        for (const value of left) {
            if (!right.has(value)) {
                count++;
            }
        }
        for (const value of right) {
            if (!left.has(value)) {
                count++;
            }
        }
        return count;
    }

    private frequencyChange(
        currentAnalyses: Array<{ themes: string[] }>,
        previousAnalyses: Array<{ themes: string[] }>,
    ): number {
        const current = this.collectValues(
            currentAnalyses,
            'themes',
        );
        const previous = this.collectValues(
            previousAnalyses,
            'themes',
        );
        if (current.size === 0 && previous.size === 0) {
            return 0;
        }
        return this.symmetricDifferenceSize(current, previous) /
            Math.max(1, current.size + previous.size);
    }

    private buildResult(
        status: InsightEligibilityResult['status'],
        eligible: boolean,
        reasonCode: InsightEligibilityReason,
        snapshot: InsightEligibilitySnapshot,
    ): InsightEligibilityResult {
        return { status, eligible, reasonCode, snapshot };
    }

    private emptySnapshot(): InsightEligibilitySnapshot {
        return {
            isInitialGeneration: false,
            latestSuccessfulGenerationAt: null,
            latestSuccessfulGenerationCheckpoint: 0,
            latestAnalysisCheckpoint: 0,
            newEntryCount: 0,
            distinctJournalingDays: 0,
            distinctNewJournalingDays: 0,
            elapsedJournalingDays: 0,
            earliestJournalAt: null,
            meaningfulContextChanged: false,
            contextChangeScore: 0,
        };
    }
}
