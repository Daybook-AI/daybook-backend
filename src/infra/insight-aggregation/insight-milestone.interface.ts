import {
    InsightEligibilityResult,
    InsightGenerationReservationResult,
} from './insight-milestone.types';

export interface IInsightMilestoneService {
    evaluateEligibility(
        userId: number,
        triggerReason: string,
    ): Promise<InsightEligibilityResult>;
    reserveGeneration(
        userId: number,
        eligibility: InsightEligibilityResult,
        triggerReason: string,
    ): Promise<InsightGenerationReservationResult>;
    recoverExpiredRuns(cutoff: Date): Promise<number>;
}
