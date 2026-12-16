import { InsightCategory } from 'generated/prisma/enums';
import { InsightDecisionAction } from 'src/core/enums/insight.enum';

export { InsightDecisionAction };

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
