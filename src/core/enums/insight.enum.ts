export enum InsightDecisionAction {
    Create = 'CREATE',
    Update = 'UPDATE',
    Retain = 'RETAIN',
    Resolve = 'RESOLVE',
}

export enum InsightGenerationTriggerReason {
    EntryAnalysisCompleted = 'entry_analysis_completed',
}

export enum InsightEligibilityStatus {
    Eligible = 'ELIGIBLE',
    NotEligible = 'NOT_ELIGIBLE',
    AlreadyActive = 'ALREADY_ACTIVE',
}

export enum InsightEligibilityReason {
    InitialThresholdMet = 'INITIAL_THRESHOLD_MET',
    SubsequentThresholdMet = 'SUBSEQUENT_THRESHOLD_MET',
    InitialEntriesInsufficient = 'INITIAL_ENTRIES_INSUFFICIENT',
    InitialDurationInsufficient = 'INITIAL_DURATION_INSUFFICIENT',
    InitialDistinctDaysInsufficient = 'INITIAL_DISTINCT_DAYS_INSUFFICIENT',
    InitialContextQualityInsufficient = 'INITIAL_CONTEXT_QUALITY_INSUFFICIENT',
    NewEntriesInsufficient = 'NEW_ENTRIES_INSUFFICIENT',
    MinimumIntervalNotMet = 'MINIMUM_INTERVAL_NOT_MET',
    DistinctDaysInsufficient = 'DISTINCT_DAYS_INSUFFICIENT',
    NoMeaningfulContextChange = 'NO_MEANINGFUL_CONTEXT_CHANGE',
    NoAnalysesAvailable = 'NO_ANALYSES_AVAILABLE',
    GenerationAlreadyActive = 'GENERATION_ALREADY_ACTIVE',
}

export enum InsightGenerationReservationReason {
    Reserved = 'RESERVED',
    AlreadyActive = 'ALREADY_ACTIVE',
    NotEligible = 'NOT_ELIGIBLE',
}
