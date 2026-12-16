import { AggregationResult } from './insight-aggregation.types';

export interface IInsightAggregationService {
    incrementPendingEntries(userId: number): Promise<void>;
    maybeAggregate(userId: number): Promise<AggregationResult>;
    aggregateUserContext(userId: number, forceRecalculation?: boolean): Promise<AggregationResult>;
    invalidateJournalContext(userId: number, journalId: number): Promise<void>;
}
