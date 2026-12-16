import {
    InsightEligibilityReason,
    InsightEligibilityStatus,
    InsightGenerationReservationReason,
} from 'src/core/enums/insight.enum';

export {
    InsightEligibilityReason,
    InsightEligibilityStatus,
};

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
    reasonCode: InsightGenerationReservationReason;
}
