import { Injectable } from '@nestjs/common';
import {
    IUserInsightContextRepository,
    EntryAnalysisWithJournal,
    UpdateAggregationData,
} from '../interface/user-insight-context-repo.interface';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { UserInsightContext } from 'generated/prisma/client';

@Injectable()
export class UserInsightContextRepository implements IUserInsightContextRepository {
    constructor(private readonly _prisma: PrismaService) {}

    async findByUserId(userId: number): Promise<UserInsightContext | null> {
        return this._prisma.userInsightContext.findUnique({ where: { userId } });
    }

    async create(userId: number): Promise<UserInsightContext> {
        return this._prisma.userInsightContext.create({
            data: { userId, context: {} },
        });
    }

    async upsert(userId: number): Promise<UserInsightContext> {
        return this._prisma.userInsightContext.upsert({
            where: { userId },
            create: { userId, context: {} },
            update: {},
        });
    }

    async incrementPendingEntries(
        userId: number,
        count = 1,
    ): Promise<UserInsightContext> {
        return this._prisma.userInsightContext.upsert({
            where: { userId },
            create: {
                userId,
                context: {},
                pendingEntries: count,
                totalAnalyzedEntries: count,
            },
            update: {
                pendingEntries: { increment: count },
                totalAnalyzedEntries: { increment: count },
            },
        });
    }

    async findUnprocessedAnalyses(
        userId: number,
        checkpoint: number,
        limit: number,
    ): Promise<EntryAnalysisWithJournal[]> {
        return this._prisma.entryAnalysis.findMany({
            where: {
                id: { gt: checkpoint },
                journal: { userId, isDeleted: false },
            },
            select: {
                id: true,
                journalId: true,
                themes: true,
                emotionalTone: true,
                suggestedActions: true,
                journal: { select: { id: true, createdAt: true } },
            },
            orderBy: { id: 'asc' },
            take: limit,
        }) as unknown as Promise<EntryAnalysisWithJournal[]>;
    }

    async findAnalysesByPeriod(
        userId: number,
        startDate: Date,
        endDate: Date,
    ): Promise<EntryAnalysisWithJournal[]> {
        return this._prisma.entryAnalysis.findMany({
            where: {
                journal: {
                    userId,
                    isDeleted: false,
                    createdAt: { gte: startDate, lte: endDate },
                },
            },
            select: {
                id: true,
                journalId: true,
                themes: true,
                emotionalTone: true,
                suggestedActions: true,
                journal: { select: { id: true, createdAt: true } },
            },
            orderBy: { id: 'asc' },
        }) as unknown as Promise<EntryAnalysisWithJournal[]>;
    }

    async findLatestAnalysisId(userId: number): Promise<number> {
        const analysis = await this._prisma.entryAnalysis.findFirst({
            where: {
                journal: { userId, isDeleted: false },
            },
            orderBy: { id: 'desc' },
            select: { id: true },
        });

        return analysis?.id ?? 0;
    }

    async invalidateJournalAnalyses(
        userId: number,
        journalId: number,
    ): Promise<number> {
        const context = await this.upsert(userId);
        const analyses = await this._prisma.entryAnalysis.findMany({
            where: {
                journalId,
                journal: { userId },
            },
            select: { id: true },
        });

        if (analyses.length === 0) {
            return 0;
        }

        const unprocessedCount = analyses.filter(
            (analysis) => analysis.id > context.lastGenerationCheckpoint,
        ).length;

        await this._prisma.$transaction([
            this._prisma.entryAnalysis.deleteMany({
                where: {
                    journalId,
                    journal: { userId },
                },
            }),
            this._prisma.userInsightContext.update({
                where: { userId },
                data: {
                    pendingEntries: Math.max(
                        0,
                        context.pendingEntries - unprocessedCount,
                    ),
                    totalAnalyzedEntries: Math.max(
                        0,
                        context.totalAnalyzedEntries - analyses.length,
                    ),
                },
            }),
        ]);

        return analyses.length;
    }

    async updateAggregation(
        userId: number,
        data: UpdateAggregationData,
    ): Promise<UserInsightContext> {
        const context = await this.findByUserId(userId);

        return this._prisma.userInsightContext.update({
            where: { userId },
            data: {
                context: data.context as any,
                lastAggregatedVersion: { increment: 1 },
                lastGenerationCheckpoint: data.checkpoint,
                pendingEntries: Math.max(
                    0,
                    (context?.pendingEntries ?? 0) - data.processedEntries,
                ),
                lastGeneratedAt: data.generatedAt,
            },
        });
    }
}
