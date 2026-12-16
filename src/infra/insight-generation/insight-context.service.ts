import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { InsightStatus } from 'generated/prisma/enums';
import {
    InsightContextEvidence,
    InsightContextPreviousInsight,
    PreparedInsightContext,
} from './insight-context.types';
import {
    INSIGHT_CONTEXT_TOKEN_BUDGET,
    INSIGHT_EVIDENCE_LIMIT,
} from './insight-generation.config';

@Injectable()
export class InsightContextService {
    constructor(private readonly prisma: PrismaService) {}

    async prepare(
        userId: number,
        successfulCheckpoint: number,
    ): Promise<PreparedInsightContext> {
        const [context, previous, latestAnalysis] =
            await Promise.all([
                this.prisma.userInsightContext.findUnique({
                    where: { userId },
                }),
                this.prisma.insight.findMany({
                    where: {
                        userId,
                        status: {
                            in: [InsightStatus.ACTIVE, InsightStatus.RESOLVED],
                        },
                    },
                    select: {
                        id: true,
                        category: true,
                        title: true,
                        content: true,
                        confidence: true,
                        status: true,
                        firstObservedAt: true,
                        lastObservedAt: true,
                        resolvedAt: true,
                        evidence: {
                            select: { journalId: true },
                        },
                    },
                    orderBy: { lastObservedAt: 'desc' },
                }),
                this.prisma.entryAnalysis.findFirst({
                    where: {
                        journal: { userId, isDeleted: false },
                    },
                    select: { id: true },
                    orderBy: { id: 'desc' },
                }),
            ]);

        const previousEvidenceJournalIds = [
            ...new Set(
                previous.flatMap((insight) =>
                    insight.evidence.map((item) => item.journalId),
                ),
            ),
        ];
        const analyses = await this.prisma.entryAnalysis.findMany({
            where: {
                journal: { userId, isDeleted: false },
                OR: [
                    { id: { gt: successfulCheckpoint } },
                    { journalId: { in: previousEvidenceJournalIds } },
                ],
            },
            select: {
                id: true,
                journalId: true,
                summary: true,
                themes: true,
                emotionalTone: true,
                suggestedActions: true,
                journal: {
                    select: { createdAt: true },
                },
            },
            orderBy: { id: 'desc' },
            take: 120,
        });

        const previousInsights: InsightContextPreviousInsight[] =
            previous.map((insight) => ({
                id: insight.id,
                category: insight.category,
                title: insight.title,
                description: insight.content,
                confidence: insight.confidence,
                status: insight.status,
                firstObservedAt: insight.firstObservedAt.toISOString(),
                lastObservedAt: insight.lastObservedAt.toISOString(),
                resolvedAt: insight.resolvedAt?.toISOString() ?? null,
                evidenceJournalIds: insight.evidence.map(
                    (item) => item.journalId,
                ),
            }));

        const activeThemeText = previous
            .filter((insight) => insight.status === InsightStatus.ACTIVE)
            .map((insight) =>
                `${insight.title} ${insight.category} ${insight.content}`,
            )
            .join(' ')
            .toLowerCase();

        let evidence = analyses.map((analysis, index) => {
            const analysisText =
                `${analysis.summary} ${analysis.themes.join(' ')} ${analysis.emotionalTone.join(' ')} ${analysis.suggestedActions.join(' ')}`
                    .toLowerCase();
            const activeEvidenceIds = new Set(
                previous
                    .filter(
                        (insight) =>
                            insight.status === InsightStatus.ACTIVE,
                    )
                    .flatMap((insight) =>
                        insight.evidence.map((item) => item.journalId),
                    ),
            );

            let relevanceScore =
                activeEvidenceIds.has(analysis.journalId) ? 100 : 0;
            for (const word of analysisText
                .split(/\W+/)
                .filter((word) => word.length >= 4)) {
                if (activeThemeText.includes(word)) {
                    relevanceScore += 2;
                }
            }
            relevanceScore += Math.max(0, 40 - index);

            return {
                journalId: analysis.journalId,
                analysisId: analysis.id,
                journalDate: analysis.journal.createdAt.toISOString(),
                summary: analysis.summary,
                themes: analysis.themes,
                emotionalTone: analysis.emotionalTone,
                suggestedActions: analysis.suggestedActions,
                relevanceScore,
            } satisfies InsightContextEvidence;
        });

        const byJournal = new Map<number, InsightContextEvidence>();
        for (const item of evidence.sort(
            (left, right) =>
                right.relevanceScore - left.relevanceScore,
        )) {
            if (!byJournal.has(item.journalId)) {
                byJournal.set(item.journalId, item);
            }
        }
        evidence = [...byJournal.values()].slice(
            0,
            this.getEvidenceLimit(),
        );

        let prepared: PreparedInsightContext = {
            schemaVersion: 1,
            contextVersion: context?.lastAggregatedVersion ?? 0,
            aggregatedContext: this.compactAggregatedContext(
                context?.context,
            ),
            previousInsights,
            evidence,
            latestAnalysisCheckpoint: latestAnalysis?.id ?? 0,
            estimatedInputTokens: 0,
        };

        prepared.estimatedInputTokens =
            this.estimateTokens(JSON.stringify(prepared));

        const budget = this.getContextTokenBudget();
        while (
            prepared.estimatedInputTokens > budget &&
            prepared.evidence.length > 0
        ) {
            prepared.evidence.pop();
            prepared.estimatedInputTokens =
                this.estimateTokens(JSON.stringify(prepared));
        }

        return prepared;
    }

    private compactAggregatedContext(context: unknown): unknown {
        if (!context || typeof context !== 'object') {
            return null;
        }

        const value = context as Record<string, unknown>;
        const compact = { ...value };

        if (
            typeof compact.patterns === 'object' &&
            compact.patterns !== null
        ) {
            const patterns =
                compact.patterns as Record<string, unknown>;
            for (const key of [
                'themes',
                'emotionalTones',
                'suggestedActions',
            ]) {
                if (Array.isArray(patterns[key])) {
                    patterns[key] = patterns[key].slice(0, 12);
                }
            }
        }
        if (Array.isArray(compact.recentObservations)) {
            compact.recentObservations =
                compact.recentObservations.slice(0, 10);
        }

        return compact;
    }

    private estimateTokens(value: string): number {
        return Math.ceil(value.length / 4);
    }

    private getContextTokenBudget(): number {
        const value = Number(process.env.INSIGHT_CONTEXT_TOKEN_BUDGET);
        return Number.isFinite(value) && value > 0
            ? value
            : INSIGHT_CONTEXT_TOKEN_BUDGET;
    }

    private getEvidenceLimit(): number {
        const value = Number(process.env.INSIGHT_EVIDENCE_LIMIT);
        return Number.isFinite(value) && value > 0
            ? value
            : INSIGHT_EVIDENCE_LIMIT;
    }
}
