import { Injectable } from '@nestjs/common';
import {
    GenerationStatus,
    InsightCategory,
    InsightStatus,
} from 'generated/prisma/enums';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { InsightDecisionAction } from 'src/core/enums/insight.enum';
import { InsightDecision } from './insight-generation.types';
import {
    InsightRunCompletion,
} from './insight-decision-processor';

@Injectable()
export class InsightLifecycleService {
    constructor(private readonly prisma: PrismaService) {}

    async processValidatedDecisions(
        decisions: InsightDecision[],
        completion: InsightRunCompletion,
    ): Promise<void> {
        await this.prisma.$transaction(async (tx) => {
            const run = await tx.insightGenerationRun.findUnique({
                where: { id: completion.runId },
                select: {
                    id: true,
                    userId: true,
                    status: true,
                    workerId: true,
                    leaseExpiresAt: true,
                },
            });
            if (
                !run ||
                run.userId !== completion.userId ||
                run.status !== GenerationStatus.PROCESSING ||
                run.workerId !== completion.workerId ||
                !run.leaseExpiresAt ||
                run.leaseExpiresAt <= new Date()
            ) {
                throw new Error('STALE_OR_INVALID_GENERATION_WORKER');
            }

            const counts = {
                [InsightDecisionAction.Create]: 0,
                [InsightDecisionAction.Update]: 0,
                [InsightDecisionAction.Retain]: 0,
                [InsightDecisionAction.Resolve]: 0,
            };

            for (const decision of decisions) {
                if (
                    decision.action === InsightDecisionAction.Create
                ) {
                    const logicalKey =
                        this.createLogicalKey(
                            decision.category,
                            decision.title,
                        );
                    const existing =
                        await tx.insight.findFirst({
                            where: {
                                userId: completion.userId,
                                OR: [
                                    { logicalKey },
                                    {
                                        category: decision.category,
                                        title: {
                                            equals:
                                                decision.title,
                                            mode: 'insensitive',
                                        },
                                    },
                                ],
                                status: {
                                    in: [
                                        InsightStatus.ACTIVE,
                                        InsightStatus.RESOLVED,
                                    ],
                                },
                            },
                            orderBy: [
                                { status: 'asc' },
                                { lastObservedAt: 'desc' },
                            ],
                        });

                    if (existing) {
                        await tx.insight.update({
                            where: { id: existing.id },
                            data: {
                                logicalKey,
                                category:
                                    decision.category as InsightCategory,
                                title: decision.title,
                                content: decision.description,
                                confidence:
                                    decision.confidence,
                                status: InsightStatus.ACTIVE,
                                resolvedAt: null,
                                lastObservedAt: new Date(),
                                generationRunId:
                                    completion.runId,
                            },
                        });
                        await this.syncEvidence(
                            tx,
                            existing.id,
                            completion.userId,
                            decision.evidence.supportingJournalIds,
                        );
                        counts[InsightDecisionAction.Update]++;
                        continue;
                    }

                    const insight = await tx.insight.create({
                        data: {
                            userId: completion.userId,
                            generationRunId:
                                completion.runId,
                            logicalKey,
                            category:
                                decision.category as InsightCategory,
                            title: decision.title,
                            content: decision.description,
                            confidence:
                                decision.confidence,
                            status: InsightStatus.ACTIVE,
                            startCheckpoint:
                                completion.inputCheckpoint,
                            endCheckpoint: null,
                            periodStart: null,
                            periodEnd: null,
                            firstObservedAt: new Date(),
                            lastObservedAt: new Date(),
                        },
                    });
                    await this.syncEvidence(
                        tx,
                        insight.id,
                        completion.userId,
                        decision.evidence.supportingJournalIds,
                    );
                    counts[InsightDecisionAction.Create]++;
                    continue;
                }

                if (
                    decision.action ===
                    InsightDecisionAction.Update
                ) {
                    const targetId = decision.targetInsightId;
                    if (!targetId) {
                        continue;
                    }
                    const target = await tx.insight.findFirst({
                        where: {
                            id: targetId,
                            userId: completion.userId,
                            status: InsightStatus.ACTIVE,
                        },
                        select: { id: true },
                    });
                    if (!target) {
                        throw new Error(
                            'VALIDATED_UPDATE_TARGET_NOT_FOUND',
                        );
                    }
                    const logicalKey =
                        this.createLogicalKey(
                            decision.category,
                            decision.title,
                        );
                    await tx.insight.update({
                        where: { id: targetId },
                        data: {
                            logicalKey,
                            category:
                                decision.category as InsightCategory,
                            title: decision.title,
                            content: decision.description,
                            confidence:
                                decision.confidence,
                            lastObservedAt: new Date(),
                            generationRunId:
                                completion.runId,
                        },
                    });
                    await this.syncEvidence(
                        tx,
                        targetId,
                        completion.userId,
                        decision.evidence.supportingJournalIds,
                    );
                    counts[InsightDecisionAction.Update]++;
                    continue;
                }

                if (
                    decision.action ===
                    InsightDecisionAction.Retain
                ) {
                    const targetId = decision.targetInsightId;
                    if (!targetId) {
                        continue;
                    }
                    const target = await tx.insight.findFirst({
                        where: {
                            id: targetId,
                            userId: completion.userId,
                            status: InsightStatus.ACTIVE,
                        },
                        select: { id: true },
                    });
                    if (!target) {
                        throw new Error(
                            'VALIDATED_RETAIN_TARGET_NOT_FOUND',
                        );
                    }
                    counts[InsightDecisionAction.Retain]++;
                    continue;
                }

                if (
                    decision.action ===
                    InsightDecisionAction.Resolve
                ) {
                    const targetId = decision.targetInsightId;
                    if (!targetId) {
                        continue;
                    }
                    const target = await tx.insight.findFirst({
                        where: {
                            id: targetId,
                            userId: completion.userId,
                            status: InsightStatus.ACTIVE,
                        },
                        select: { id: true },
                    });
                    if (!target) {
                        throw new Error(
                            'VALIDATED_RESOLVE_TARGET_NOT_FOUND',
                        );
                    }
                    await tx.insight.update({
                        where: { id: targetId },
                        data: {
                            status: InsightStatus.RESOLVED,
                            resolvedAt: new Date(),
                            lastObservedAt: new Date(),
                            generationRunId:
                                completion.runId,
                        },
                    });
                    counts[InsightDecisionAction.Resolve]++;
                }
            }

            const runCompletionUpdate =
                await tx.insightGenerationRun.updateMany({
                where: {
                    id: completion.runId,
                    userId: completion.userId,
                    status: GenerationStatus.PROCESSING,
                    workerId: completion.workerId,
                    leaseExpiresAt: { gt: new Date() },
                },
                data: {
                    status: GenerationStatus.COMPLETED,
                    outputCheckpoint:
                        completion.outputCheckpoint,
                    modelUsed: completion.modelUsed,
                    contextVersion:
                        completion.contextVersion,
                    promptVersion:
                        completion.promptVersion,
                    durationMs: completion.durationMs,
                    createCount:
                        counts[InsightDecisionAction.Create],
                    updateCount:
                        counts[InsightDecisionAction.Update],
                    retainCount:
                        counts[InsightDecisionAction.Retain],
                    resolveCount:
                        counts[InsightDecisionAction.Resolve],
                    validationErrors:
                        completion.validationErrors.length > 0
                            ? completion.validationErrors
                            : undefined,
                    promptTokens:
                        completion.promptTokens,
                    completionTokens:
                        completion.completionTokens,
                    totalTokens:
                        completion.promptTokens !== undefined &&
                        completion.completionTokens !== undefined
                            ? completion.promptTokens +
                                completion.completionTokens
                            : undefined,
                    completedAt: new Date(),
                    leaseExpiresAt: null,
                },
            });
            if (runCompletionUpdate.count !== 1) {
                throw new Error(
                    'STALE_GENERATION_RUN_COMPLETION',
                );
            }

            const successfulContext =
                await tx.userInsightContext.findUnique({
                    where: { userId: completion.userId },
                    select: {
                        lastSuccessfulGenerationCheckpoint: true,
                    },
                });
            if (
                successfulContext &&
                successfulContext.lastSuccessfulGenerationCheckpoint >
                    completion.outputCheckpoint
            ) {
                throw new Error(
                    'GENERATION_CHECKPOINT_WENT_BACKWARD',
                );
            }
            await tx.userInsightContext.upsert({
                where: { userId: completion.userId },
                create: {
                    userId: completion.userId,
                    context: {},
                    lastSuccessfulGenerationAt: new Date(),
                    lastSuccessfulGenerationCheckpoint:
                        completion.outputCheckpoint,
                },
                update: {
                    lastSuccessfulGenerationAt: new Date(),
                    lastSuccessfulGenerationCheckpoint:
                        completion.outputCheckpoint,
                },
            });
        }, {
            isolationLevel: 'Serializable',
        });
    }

    private createLogicalKey(
        category: string,
        title: string,
    ): string {
        const normalizedTitle =
            title
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/(^-|-$)/g, '');
        return `${category.toLowerCase()}:${normalizedTitle}`;
    }

    private async syncEvidence(
        tx: any,
        insightId: number,
        userId: number,
        supportingJournalIds: number[],
    ): Promise<void> {
        const uniqueIds = [...new Set(supportingJournalIds)];
        if (uniqueIds.length > 0) {
            const owned = await tx.journal.findMany({
                where: {
                    id: { in: uniqueIds },
                    userId,
                    isDeleted: false,
                },
                select: { id: true },
            });
            if (owned.length !== uniqueIds.length) {
                throw new Error(
                    'INVALID_OR_UNOWNED_JOURNAL_EVIDENCE',
                );
            }
        }

        if (uniqueIds.length > 0) {
            await tx.insightEvidence.deleteMany({
                where: {
                    insightId,
                    journalId: { notIn: uniqueIds },
                },
            });
            await tx.insightEvidence.createMany({
                data: uniqueIds.map((journalId) => ({
                    insightId,
                    journalId,
                })),
                skipDuplicates: true,
            });
        } else {
            await tx.insightEvidence.deleteMany({
                where: { insightId },
            });
        }
    }
}
