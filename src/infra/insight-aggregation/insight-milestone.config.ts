export interface InsightMilestoneConfig {
    minimumInitialEntries: number;
    minimumInitialJournalingDays: number;
    minimumInitialDistinctDays: number;
    minimumSubsequentEntries: number;
    minimumSubsequentDistinctDays: number;
    minimumDaysBetweenGenerations: number;
    meaningfulContextChangeThreshold: number;
    minimumMeaningfulNewThemes: number;
    leaseDurationMinutes: number;
    stuckRunRecoveryMinutes: number;
}

export const DEFAULT_INSIGHT_MILESTONE_CONFIG: InsightMilestoneConfig = {
    minimumInitialEntries: 10,
    minimumInitialJournalingDays: 7,
    minimumInitialDistinctDays: 3,
    minimumSubsequentEntries: 10,
    minimumSubsequentDistinctDays: 3,
    minimumDaysBetweenGenerations: 7,
    meaningfulContextChangeThreshold: 0.2,
    minimumMeaningfulNewThemes: 2,
    leaseDurationMinutes: 15,
    stuckRunRecoveryMinutes: 30,
};
