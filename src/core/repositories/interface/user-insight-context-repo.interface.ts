import { UserInsightContext } from 'generated/prisma/client';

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
}
