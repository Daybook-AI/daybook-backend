export type InsightEligibilityStatus =
    | 'ELIGIBLE'
    | 'NOT_ELIGIBLE'
    | 'ALREADY_ACTIVE';

export type InsightEligibilityReason =
    | 'INITIAL_THRESHOLD_MET'
    | 'SUBSEQUENT_THRESHOLD_MET'
    | 'INITIAL_ENTRIES_INSUFFICIENT'
    | 'INITIAL_DURATION_INSUFFICIENT'
    | 'INITIAL_DISTINCT_DAYS_INSUFFICIENT'
    | 'INITIAL_CONTEXT_QUALITY_INSUFFICIENT'
    | 'NEW_ENTRIES_INSUFFICIENT'
    | 'MINIMUM_INTERVAL_NOT_MET'
    | 'DISTINCT_DAYS_INSUFFICIENT'
    | 'NO_MEANINGFUL_CONTEXT_CHANGE'
    | 'NO_ANALYSES_AVAILABLE'
    | 'GENERATION_ALREADY_ACTIVE';

export interface InsightEligibilitySnapshot {
    isInitialGeneration: boolean;
    latestSuccessfulGenerationAt: Date | null;
    latestSuccessfulGenerationCheckpoint: number;
    latestAnalysisCheckpoint: number;
    newEntryCount: number;
    distinctJournalingDays: number;
    distinctNewJournalingDays: number;
    elapsedJournalingDays: number;
    earliestJournalAt: Date | null;
    meaningfulContextChanged: boolean;
    contextChangeScore: number;
}

export interface InsightEligibilityResult {
    status: InsightEligibilityStatus;
    eligible: boolean;
    reasonCode: InsightEligibilityReason;
    snapshot: InsightEligibilitySnapshot;
}

export interface InsightGenerationReservationResult {
    reserved: boolean;
    runId: number | null;
    reasonCode: 'RESERVED' | 'ALREADY_ACTIVE' | 'NOT_ELIGIBLE';
}
