import { Injectable } from '@nestjs/common';
import {
    IUserInsightContextRepository,
    EntryAnalysisWithJournal,
    UpdateAggregationData,
} from '../interface/user-insight-context-repo.interface';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { UserInsightContext } from 'generated/prisma/client';
import { InsightGenerationRun } from 'generated/prisma/client';
import { GenerationStatus } from 'generated/prisma/enums';
import {
    InsightGenerationReservation,
    InsightMilestoneMetrics,
} from '../interface/user-insight-context-repo.interface';
import {
    InsightGenerationReservationReason,
    InsightGenerationTriggerReason,
} from 'src/core/enums/insight.enum';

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
                lastAggregatedAt: data.generatedAt,
            },
        });
    }

    async findLatestCompletedGeneration(
        userId: number,
    ): Promise<InsightGenerationRun | null> {
        return this._prisma.insightGenerationRun.findFirst({
            where: { userId, status: GenerationStatus.COMPLETED },
            orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
        });
    }

    async findActiveGeneration(
        userId: number,
    ): Promise<InsightGenerationRun | null> {
        return this._prisma.insightGenerationRun.findFirst({
            where: {
                userId,
                status: {
                    in: [
                        GenerationStatus.PENDING,
                        GenerationStatus.PROCESSING,
                        GenerationStatus.RETRYING,
                    ],
                },
            },
            orderBy: { createdAt: 'desc' },
        });
    }

    async getMilestoneMetrics(
        userId: number,
        successfulCheckpoint: number,
    ): Promise<InsightMilestoneMetrics> {
        const now = new Date();
        const currentPeriodStart = new Date(now);
        currentPeriodStart.setUTCDate(
            currentPeriodStart.getUTCDate() - 30,
        );
        const previousPeriodStart = new Date(now);
        previousPeriodStart.setUTCDate(
            previousPeriodStart.getUTCDate() - 60,
        );

        const [earliestJournal, journals, initialAnalyses, newAnalyses, recentAnalyses] =
            await Promise.all([
                this._prisma.journal.findFirst({
                    where: { userId, isDeleted: false },
                    orderBy: { createdAt: 'asc' },
                    select: { createdAt: true },
                }),
                this._prisma.journal.findMany({
                    where: { userId, isDeleted: false },
                    select: { createdAt: true },
                }),
                this._prisma.entryAnalysis.findMany({
                    where: {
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
                }),
                this._prisma.entryAnalysis.findMany({
                    where: {
                        id: { gt: successfulCheckpoint },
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
                }),
                this._prisma.entryAnalysis.findMany({
                    where: {
                        journal: {
                            userId,
                            isDeleted: false,
                            createdAt: {
                                gte: previousPeriodStart,
                                lte: now,
                            },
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
                }),
            ]);

        const distinctDayCount = (dates: Date[]): number =>
            new Set(
                dates.map((date) =>
                    date.toISOString().substring(0, 10),
                ),
            ).size;

        const elapsedJournalingDays = earliestJournal
            ? Math.max(
                0,
                (now.getTime() - earliestJournal.createdAt.getTime()) /
                    (1000 * 60 * 60 * 24),
            )
            : 0;

        const currentAnalyses = recentAnalyses.filter(
            (analysis) =>
                analysis.journal.createdAt >= currentPeriodStart,
        ) as unknown as EntryAnalysisWithJournal[];
        const previousAnalyses = recentAnalyses.filter(
            (analysis) =>
                analysis.journal.createdAt < currentPeriodStart,
        ) as unknown as EntryAnalysisWithJournal[];

        return {
            earliestJournalAt: earliestJournal?.createdAt ?? null,
            elapsedJournalingDays,
            distinctJournalingDays: distinctDayCount(
                journals.map((journal) => journal.createdAt),
            ),
            distinctNewJournalingDays: distinctDayCount(
                newAnalyses.map((analysis) => analysis.journal.createdAt),
            ),
            latestAnalysisCheckpoint: initialAnalyses.length > 0
                ? initialAnalyses[initialAnalyses.length - 1].id
                : 0,
            initialAnalysisCount: new Set(
                initialAnalyses.map((analysis) => analysis.journalId),
            ).size,
            newAnalysisCount: new Set(
                newAnalyses.map((analysis) => analysis.journalId),
            ).size,
            initialAnalyses:
                initialAnalyses as unknown as EntryAnalysisWithJournal[],
            currentAnalyses,
            previousAnalyses,
        };
    }

    async reserveGeneration(
        userId: number,
        inputCheckpoint: number,
        triggerReason: InsightGenerationTriggerReason,
        workerId?: string,
    ): Promise<InsightGenerationReservation> {
        try {
            const run = await this._prisma.$transaction(async (tx) => {
                const activeRun = await tx.insightGenerationRun.findFirst({
                    where: {
                        userId,
                        status: {
                            in: [
                                GenerationStatus.PENDING,
                                GenerationStatus.PROCESSING,
                                GenerationStatus.RETRYING,
                            ],
                        },
                    },
                    select: { id: true },
                });

                if (activeRun) {
                    return null;
                }

                await tx.userInsightContext.upsert({
                    where: { userId },
                    create: { userId, context: {} },
                    update: {},
                });

                return tx.insightGenerationRun.create({
                    data: {
                        userId,
                        triggerReason,
                        inputCheckpoint,
                        status: GenerationStatus.PENDING,
                        workerId: workerId ?? null,
                    },
                });
            });

            return run
                ? {
                    reserved: true,
                    runId: run.id,
                    reasonCode: InsightGenerationReservationReason.Reserved,
                }
                : {
                    reserved: false,
                    runId: null,
                    reasonCode: InsightGenerationReservationReason.AlreadyActive,
                };
        } catch (error: unknown) {
            if (
                typeof error === 'object' &&
                error !== null &&
                'code' in error &&
                error.code === 'P2002'
            ) {
                return {
                    reserved: false,
                    runId: null,
                    reasonCode: InsightGenerationReservationReason.AlreadyActive,
                };
            }
            throw error;
        }
    }

    async recoverExpiredRuns(cutoff: Date): Promise<number> {
        const expiredResult = await this._prisma.insightGenerationRun.updateMany({
            where: {
                status: {
                    in: [
                        GenerationStatus.PENDING,
                        GenerationStatus.PROCESSING,
                        GenerationStatus.RETRYING,
                    ],
                },
                OR: [
                    {
                        status: GenerationStatus.PROCESSING,
                        leaseExpiresAt: { lt: cutoff },
                    },
                    {
                        status: GenerationStatus.PENDING,
                        createdAt: { lt: cutoff },
                    },
                ],
            },
            data: {
                status: GenerationStatus.FAILED,
                errorMessage: 'Generation run lease expired before completion',
                completedAt: new Date(),
            },
        });
        const retryResult = await this._prisma.$transaction(async (tx) => {
            const ready = await tx.insightGenerationRun.findMany({
                where: {
                    status: GenerationStatus.RETRYING,
                    nextRetryAt: { lte: new Date() },
                },
                select: { id: true },
            });
            let count = 0;
            for (const run of ready) {
                const updated =
                    await tx.insightGenerationRun.updateMany({
                        where: {
                            id: run.id,
                            status: GenerationStatus.RETRYING,
                        },
                        data: {
                            status: GenerationStatus.PENDING,
                            workerId: null,
                            leaseExpiresAt: null,
                            nextRetryAt: null,
                            failureKind: null,
                            attemptCount: { increment: 1 },
                        },
                    });
                count += updated.count;
            }
            return count;
        });

        return expiredResult.count + retryResult;
    }
}
