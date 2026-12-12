
export interface PatternFrequency {
    name: string;
    count: number;
    frequency: number;
}

export interface PatternTrend {
    name: string;
    currentCount: number;
    previousCount: number;
    direction: 'increasing' | 'decreasing' | 'stable' | 'new';
}

export interface DailyActivity {
    date: string;
    entries: number;
}

export interface AggregatedPatterns {
    themes: PatternFrequency[];
    emotionalTones: PatternFrequency[];
    suggestedActions: PatternFrequency[];
}

export interface AggregatedInsightContext {
    schemaVersion: number;

    period: {
        start: string;
        end: string;
    };

    statistics: {
        totalEntries: number;
        analyzedEntries: number;
    };

    patterns: AggregatedPatterns;

    trends: {
        themes: PatternTrend[];
    };

    dailyActivity: DailyActivity[];

    recentObservations: string[];

    generatedAt: string;
}

export interface AggregationCheckResult {
    aggregated: boolean;
    reason: string;
    processedEntries?: number;
    checkpoint?: number;
    version?: number;
}

export interface AggregationResult {
    aggregated: boolean;
    reason: string;
    processedEntries?: number;
    checkpoint?: number;
    version?: number;
}
