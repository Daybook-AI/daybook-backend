import { Injectable } from '@nestjs/common';
import { InsightDecision } from './insight-generation.types';
import { InsightLifecycleService } from './insight-lifecycle.service';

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
    workerId: string;
}

@Injectable()
export class InsightDecisionProcessor {
    constructor(private readonly lifecycle: InsightLifecycleService) {}

    async processAndComplete(
        decisions: InsightDecision[],
        completion: InsightRunCompletion,
    ): Promise<void> {
        await this.lifecycle.processValidatedDecisions(
            decisions,
            completion,
        );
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
