import { Injectable } from '@nestjs/common';
import {
    InsightCategory,
    InsightStatus,
} from 'generated/prisma/enums';
import { InsightDecisionAction } from 'src/core/enums/insight.enum';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import {
    InsightDecision,
    InsightGenerationResponse,
    ValidatedInsightDecisions,
} from './insight-generation.types';

@Injectable()
export class InsightResponseValidator {
    constructor(private readonly prisma: PrismaService) {}

    parseJsonResponse(content: string): InsightGenerationResponse {
        let parsed: unknown;
        try {
            parsed = JSON.parse(content);
        } catch {
            throw new Error('INVALID_JSON');
        }

        if (
            typeof parsed !== 'object' ||
            parsed === null ||
            !('decisions' in parsed) ||
            !Array.isArray(parsed.decisions)
        ) {
            throw new Error('INVALID_RESPONSE_SCHEMA');
        }
        return parsed as InsightGenerationResponse;
    }

    async validate(
        userId: number,
        response: InsightGenerationResponse,
        availableJournalIds: number[] = [],
    ): Promise<ValidatedInsightDecisions> {
        const decisions = response.decisions;
        const errors: string[] = [];
        const valid: InsightDecision[] = [];
        const seenTargets = new Set<number>();
        const seenCreateTitles = new Set<string>();
        const allowedActions = new Set([
            InsightDecisionAction.Create,
            InsightDecisionAction.Update,
            InsightDecisionAction.Retain,
            InsightDecisionAction.Resolve,
        ]);
        const allowedCategories = new Set(
            Object.values(InsightCategory),
        );

        if (decisions.length > 12) {
            errors.push('Too many insight decisions');
        }

        for (let index = 0; index < Math.min(decisions.length, 12); index++) {
            const decision = decisions[index];
            if (!decision || typeof decision !== 'object') {
                errors.push(`Decision ${index + 1} is not an object`);
                continue;
            }

            if (
                !allowedActions.has(decision.action) ||
                !allowedCategories.has(decision.category)
            ) {
                errors.push(
                    `Decision ${index + 1} has an invalid action or category`,
                );
                continue;
            }

            if (
                typeof decision.confidence !== 'number' ||
                !Number.isFinite(decision.confidence) ||
                decision.confidence < 0 ||
                decision.confidence > 1
            ) {
                errors.push(
                    `Decision ${index + 1} has invalid confidence`,
                );
                continue;
            }

            if (
                typeof decision.title !== 'string' ||
                decision.title.trim().length < 3 ||
                decision.title.trim().length > 120 ||
                typeof decision.description !== 'string' ||
                decision.description.trim().length < 10 ||
                decision.description.trim().length > 1000
            ) {
                errors.push(
                    `Decision ${index + 1} has invalid title or description`,
                );
                continue;
            }

            if (
                typeof decision.reasoning !== 'string' ||
                decision.reasoning.trim().length < 10 ||
                decision.reasoning.trim().length > 500
            ) {
                errors.push(
                    `Decision ${index + 1} has invalid reasoning`,
                );
                continue;
            }

            if (
                !decision.evidence ||
                !Array.isArray(decision.evidence.supportingJournalIds) ||
                !Array.isArray(decision.evidence.contradictingJournalIds)
            ) {
                errors.push(
                    `Decision ${index + 1} has invalid evidence`,
                );
                continue;
            }

            if (
                decision.action === InsightDecisionAction.Create &&
                decision.targetInsightId !== null
            ) {
                errors.push(
                    `CREATE decision ${index + 1} must not specify a target`,
                );
                continue;
            }
            if (
                [
                    InsightDecisionAction.Update,
                    InsightDecisionAction.Retain,
                    InsightDecisionAction.Resolve,
                ].includes(decision.action) &&
                !Number.isInteger(decision.targetInsightId)
            ) {
                errors.push(
                    `Decision ${index + 1} requires a target insight`,
                );
                continue;
            }

            if (
                [
                    InsightDecisionAction.Create,
                    InsightDecisionAction.Update,
                ].includes(decision.action) &&
                decision.evidence.supportingJournalIds.length < 2
            ) {
                errors.push(
                    `Decision ${index + 1} requires at least two supporting journals`,
                );
                continue;
            }

            if (
                seenTargets.has(decision.targetInsightId as number) &&
                decision.action !== InsightDecisionAction.Create
            ) {
                errors.push(
                    `Decision ${index + 1} duplicates a target insight`,
                );
                continue;
            }

            const createKey =
                `${decision.category}:${decision.title.trim().toLowerCase()}`;
            if (
                decision.action === InsightDecisionAction.Create &&
                seenCreateTitles.has(createKey)
            ) {
                errors.push(
                    `Decision ${index + 1} duplicates a CREATE title`,
                );
                continue;
            }

            if (
                decision.action !== InsightDecisionAction.Create &&
                Number.isInteger(decision.targetInsightId)
            ) {
                const target = await this.prisma.insight.findFirst({
                    where: {
                        id: decision.targetInsightId as number,
                        userId,
                    },
                    select: { id: true, status: true },
                });
                if (!target) {
                    errors.push(
                        `Decision ${index + 1} targets an insight the user does not own`,
                    );
                    continue;
                }
                if (
                    decision.action !== InsightDecisionAction.Retain &&
                    target.status !== InsightStatus.ACTIVE
                ) {
                    errors.push(
                        `Decision ${index + 1} targets a non-active insight`,
                    );
                    continue;
                }
                if (
                    decision.action === InsightDecisionAction.Retain &&
                    target.status !== InsightStatus.ACTIVE
                ) {
                    errors.push(
                        `Decision ${index + 1} cannot retain a resolved insight`,
                    );
                    continue;
                }
                seenTargets.add(decision.targetInsightId as number);
            }

            const supporting = [
                ...new Set(decision.evidence.supportingJournalIds),
            ];
            const contradicting = [
                ...new Set(decision.evidence.contradictingJournalIds),
            ];
            if (
                supporting.some((id) =>
                    contradicting.includes(id),
                )
            ) {
                errors.push(
                    `Decision ${index + 1} uses evidence as both supporting and contradictory`,
                );
                continue;
            }

            const evidenceIds = [
                ...new Set([...supporting, ...contradicting]),
            ];
            if (
                evidenceIds.some(
                    (id) => !Number.isInteger(id) || id <= 0,
                )
            ) {
                errors.push(
                    `Decision ${index + 1} contains invalid evidence IDs`,
                );
                continue;
            }

            if (evidenceIds.length > 0) {
                if (
                    availableJournalIds.length > 0 &&
                    evidenceIds.some(
                        (id) => !availableJournalIds.includes(id),
                    )
                ) {
                    errors.push(
                        `Decision ${index + 1} references evidence outside the prepared context`,
                    );
                    continue;
                }
                const ownedEvidence =
                    await this.prisma.journal.findMany({
                        where: {
                            id: { in: evidenceIds },
                            userId,
                            isDeleted: false,
                        },
                        select: { id: true },
                    });
                if (
                    ownedEvidence.length !== evidenceIds.length
                ) {
                    errors.push(
                        `Decision ${index + 1} references invalid or unowned evidence`,
                    );
                    continue;
                }
            }

            seenCreateTitles.add(createKey);
            valid.push({
                ...decision,
                title: decision.title.trim(),
                description: decision.description.trim(),
                reasoning: decision.reasoning.trim(),
                evidence: {
                    supportingJournalIds: supporting,
                    contradictingJournalIds: contradicting,
                },
            });
        }

        return { decisions: valid, validationErrors: errors };
    }
}
