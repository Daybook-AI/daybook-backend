import { Injectable } from '@nestjs/common';
import {
    GenerationStatus,
    InsightCategory,
    InsightStatus,
} from 'generated/prisma/enums';
import { InsightDecisionAction } from 'src/core/enums/insight.enum';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { InsightDecision } from './insight-generation.types';

export interface InsightRunCompletion {
    runId: number;
    userId: number;
    inputCheckpoint: number;
    outputCheckpoint: number;
    contextVersion: number;
    promptVersion: string;
    modelUsed: string;
    promptTokens?: number;
    completionTokens?: number;
    durationMs: number;
    validationErrors: string[];
}

@Injectable()
export class InsightDecisionProcessor {
    constructor(private readonly prisma: PrismaService) {}

    async processAndComplete(
        decisions: InsightDecision[],
        completion: InsightRunCompletion,
    ): Promise<void> {
        await this.prisma.$transaction(async (tx) => {
            const counts = {
                [InsightDecisionAction.Create]: 0,
                [InsightDecisionAction.Update]: 0,
                [InsightDecisionAction.Retain]: 0,
                [InsightDecisionAction.Resolve]: 0,
            };

            for (const decision of decisions) {
                counts[decision.action]++;

                if (decision.action === InsightDecisionAction.Create) {
                    const insight = await tx.insight.create({
                        data: {
                            userId: completion.userId,
                            generationRunId: completion.runId,
                            category:
                                decision.category as InsightCategory,
                            title: decision.title,
                            content: decision.description,
                            confidence: decision.confidence,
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
                    await this.createEvidence(
                        tx,
                        insight.id,
                        decision.evidence.supportingJournalIds,
                    );
                }

                if (decision.action === InsightDecisionAction.Update) {
                    const targetId = decision.targetInsightId;
                    if (!targetId) {
                        continue;
                    }
                    await tx.insight.update({
                        where: { id: targetId },
                        data: {
                            category:
                                decision.category as InsightCategory,
                            title: decision.title,
                            content: decision.description,
                            confidence: decision.confidence,
                            lastObservedAt: new Date(),
                            generationRunId: completion.runId,
                        },
                    });

                    const supporting =
                        decision.evidence.supportingJournalIds;
                    await tx.insightEvidence.deleteMany({
                        where:
                            supporting.length > 0
                                ? {
                                    insightId: targetId,
                                    journalId: { notIn: supporting },
                                }
                                : { insightId: targetId },
                    });
                    await this.createEvidence(
                        tx,
                        targetId,
                        supporting,
                    );
                }

                if (decision.action === InsightDecisionAction.Resolve) {
                    const targetId = decision.targetInsightId;
                    if (!targetId) {
                        continue;
                    }
                    await tx.insight.update({
                        where: { id: targetId },
                        data: {
                            status: InsightStatus.RESOLVED,
                            resolvedAt: new Date(),
                            lastObservedAt: new Date(),
                            generationRunId: completion.runId,
                        },
                    });
                }
            }

            await tx.insightGenerationRun.update({
                where: { id: completion.runId },
                data: {
                    status: GenerationStatus.COMPLETED,
                    outputCheckpoint: completion.outputCheckpoint,
                    modelUsed: completion.modelUsed,
                    contextVersion: completion.contextVersion,
                    promptVersion: completion.promptVersion,
                    durationMs: completion.durationMs,
                    createCount: counts.CREATE,
                    updateCount: counts.UPDATE,
                    retainCount: counts.RETAIN,
                    resolveCount: counts.RESOLVE,
                    validationErrors:
                        completion.validationErrors.length > 0
                            ? completion.validationErrors
                            : undefined,
                    promptTokens: completion.promptTokens,
                    completionTokens: completion.completionTokens,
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
        });
    }

    private async createEvidence(
        tx: {
            insightEvidence: {
                createMany: (args: {
                    data: Array<{
                        insightId: number;
                        journalId: number;
                    }>;
                    skipDuplicates: boolean;
                }) => Promise<unknown>;
            };
        },
        insightId: number,
        journalIds: number[],
    ): Promise<void> {
        const uniqueIds = [...new Set(journalIds)];
        if (uniqueIds.length === 0) {
            return;
        }
        await tx.insightEvidence.createMany({
            data: uniqueIds.map((journalId) => ({
                insightId,
                journalId,
            })),
            skipDuplicates: true,
        });
    }
}
