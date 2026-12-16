import { InsightDecision } from './insight-generation.types';
import { InsightRunCompletion } from './insight-decision-processor';

export interface IInsightLifecycleService {
    processValidatedDecisions(
        decisions: InsightDecision[],
        completion: InsightRunCompletion,
    ): Promise<void>;
}
