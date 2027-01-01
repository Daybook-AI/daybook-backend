import { UserInsightContext } from 'generated/prisma/client';
import { InsightGenerationRun } from 'generated/prisma/client';
import {
    InsightGenerationReservationReason,
    InsightGenerationTriggerReason,
} from 'src/core/enums/insight.enum';

export interface EntryAnalysisWithJournal {
    id: number;
    journalId: number;
    themes: string[];
    emotionalTone: string[];
    suggestedActions: string[];
    journal: {
        id: number;
        createdAt: Date;
    };
}

export interface UpdateAggregationData {
    context: object;
    checkpoint: number;
    processedEntries: number;
    generatedAt: Date;
}

export interface IUserInsightContextRepository {
    findByUserId(userId: number): Promise<UserInsightContext | null>;
    create(userId: number): Promise<UserInsightContext>;
    upsert(userId: number): Promise<UserInsightContext>;
    incrementPendingEntries(userId: number, count?: number): Promise<UserInsightContext>;
    findUnprocessedAnalyses(
        userId: number,
        checkpoint: number,
        limit: number,
    ): Promise<EntryAnalysisWithJournal[]>;
    findAnalysesByPeriod(
        userId: number,
        startDate: Date,
        endDate: Date,
    ): Promise<EntryAnalysisWithJournal[]>;
    findLatestAnalysisId(userId: number): Promise<number>;
    invalidateJournalAnalyses(userId: number, journalId: number): Promise<number>;
    updateAggregation(
        userId: number,
        data: UpdateAggregationData,
    ): Promise<UserInsightContext>;
    findLatestCompletedGeneration(
        userId: number,
    ): Promise<InsightGenerationRun | null>;
    findActiveGeneration(
        userId: number,
    ): Promise<InsightGenerationRun | null>;
    getMilestoneMetrics(
        userId: number,
        successfulCheckpoint: number,
    ): Promise<InsightMilestoneMetrics>;
    reserveGeneration(
        userId: number,
        inputCheckpoint: number,
        triggerReason: InsightGenerationTriggerReason,
        latestAnalysisCheckpoint: number,
    ): Promise<InsightGenerationReservation>;
    recoverExpiredRuns(cutoff: Date): Promise<number>;
}

export interface InsightMilestoneMetrics {
    earliestJournalAt: Date | null;
    elapsedJournalingDays: number;
    distinctJournalingDays: number;
    distinctNewJournalingDays: number;
    latestAnalysisCheckpoint: number;
    initialAnalysisCount: number;
    newAnalysisCount: number;
    initialAnalyses: EntryAnalysisWithJournal[];
    currentAnalyses: EntryAnalysisWithJournal[];
    previousAnalyses: EntryAnalysisWithJournal[];
}

export interface InsightGenerationReservation {
    reserved: boolean;
    runId: number | null;
    reasonCode: InsightGenerationReservationReason;
}
