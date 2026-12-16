import { InsightStatus } from 'generated/prisma/enums';

export interface InsightContextEvidence {
    journalId: number;
    analysisId: number;
    journalDate: string;
    summary: string;
    themes: string[];
    emotionalTone: string[];
    suggestedActions: string[];
    relevanceScore: number;
}

export interface InsightContextPreviousInsight {
    id: number;
    category: string;
    title: string;
    description: string;
    confidence: number | null;
    status: InsightStatus;
    firstObservedAt: string;
    lastObservedAt: string;
    resolvedAt: string | null;
    evidenceJournalIds: number[];
}

export interface PreparedInsightContext {
    schemaVersion: 1;
    contextVersion: number;
    aggregatedContext: unknown;
    previousInsights: InsightContextPreviousInsight[];
    evidence: InsightContextEvidence[];
    latestAnalysisCheckpoint: number;
    estimatedInputTokens: number;
}
