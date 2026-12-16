import {
    InsightEligibilityResult,
    InsightGenerationReservationResult,
} from './insight-milestone.types';
import { InsightGenerationTriggerReason } from 'src/core/enums/insight.enum';

export interface IInsightMilestoneService {
    evaluateEligibility(
        userId: number,
        triggerReason: InsightGenerationTriggerReason,
    ): Promise<InsightEligibilityResult>;
    reserveGeneration(
        userId: number,
        eligibility: InsightEligibilityResult,
        triggerReason: InsightGenerationTriggerReason,
    ): Promise<InsightGenerationReservationResult>;
    recoverExpiredRuns(cutoff: Date): Promise<number>;
}
