import { AggregationResult } from "src/infra/insight-aggregation/insight-aggregation.types";

export interface IInsightAggregationService {
    incrementPendingEntries(userId: number): Promise<void>;
    maybeAggregate(userId: number): Promise<AggregationResult>;
    aggregateUserContext(userId: number): Promise<AggregationResult>;
}