import { InsightCategory } from 'generated/prisma/enums';

export type InsightDecisionAction =
    | 'CREATE'
    | 'UPDATE'
    | 'RETAIN'
    | 'RESOLVE';

export interface InsightEvidenceContract {
    supportingJournalIds: number[];
    contradictingJournalIds: number[];
}

export interface InsightDecision {
    action: InsightDecisionAction;
    targetInsightId: number | null;
    category: InsightCategory;
    title: string;
    description: string;
    reasoning: string;
    confidence: number;
    evidence: InsightEvidenceContract;
}

export interface InsightGenerationResponse {
    decisions: InsightDecision[];
}

export interface ValidatedInsightDecisions {
    decisions: InsightDecision[];
    validationErrors: string[];
}
