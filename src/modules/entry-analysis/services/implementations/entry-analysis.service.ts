import { BadRequestException, Inject, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { EntryAnalysis } from 'generated/prisma/client';
import { IResponse } from 'src/core/common/interface';
import { ErrorMessagesEnum } from 'src/core/enums/errors.enum';
import { IEntryAnalysis, IEntryAnalysisContentApiResponse } from 'src/core/interfaces/entry-analysis.interface';
import { JournalContentType } from 'src/core/interfaces/journal.interface';
import { IEntryAnalysisReposiotry } from 'src/core/repositories/interface/entry-analysis-repo.interface';
import { IJournalRepository } from 'src/core/repositories/interface/journal-repo.interface';
import { ENTRY_ANALYSIS_REPOSITORY, JOURNAL_REPOSITORY } from 'src/core/tokens/repository.token';
import { createContentHash } from 'src/core/utility/implementation/content-hash';
import { IAITextGenerator } from 'src/infra/ai/interfaces/ai-text-generator.interface';
import { ENTRY_ANALYSIS_SYSTEM_PROMPT } from 'src/infra/ai/prompts/entry-analysis.prompt';
import { AI_TEXT_GENERATOR } from 'src/infra/ai/tokens/ai.tokens';
import { ANALYSIS_THEMES, EMOTIONAL_TONES } from 'src/core/common/analysis-taxonamy';
import { IEntryAnalysisService } from 'src/modules/entry-analysis/services/interfaces/entry-analysis-service.interface';
import { IInsightAggregationService } from 'src/infra/insight-aggregation/insight-aggregation-service.interface';
import { INSIGHT_AGGREGATION_SERVICE } from 'src/infra/insight-aggregation/tokens';
import { IInsightMilestoneService } from 'src/infra/insight-aggregation/insight-milestone.interface';
import { INSIGHT_MILESTONE_SERVICE } from 'src/infra/insight-aggregation/tokens';
import { IInsightGenerationService } from 'src/infra/insight-generation/insight-generation.interface';
import { INSIGHT_GENERATION_SERVICE } from 'src/infra/insight-generation/tokens';
import { ResponseStatus } from 'src/core/enums/response-status.enum';
import { SuccessMessagesEnum } from 'src/core/enums/success.enum';
import { AIMessageRole } from 'src/core/enums/ai-message-role.enum';
import { InsightGenerationTriggerReason } from 'src/core/enums/insight.enum';


@Injectable()
export class EntryAnalysisService implements IEntryAnalysisService {
    constructor(
        @Inject(AI_TEXT_GENERATOR)
        private readonly _aiTextGenerator: IAITextGenerator,
        @Inject(JOURNAL_REPOSITORY)
        private readonly _journalRepository: IJournalRepository,
        @Inject(ENTRY_ANALYSIS_REPOSITORY)
        private readonly _entryAnalysisRepository: IEntryAnalysisReposiotry,
        @Inject(INSIGHT_AGGREGATION_SERVICE)
        private readonly _insightAggregationService: IInsightAggregationService,
        @Inject(INSIGHT_MILESTONE_SERVICE)
        private readonly _insightMilestoneService: IInsightMilestoneService,
        @Inject(INSIGHT_GENERATION_SERVICE)
        private readonly _insightGenerationService: IInsightGenerationService,

    ) { }

    async generateAnalysis(journalId: number, userId: number): Promise<IResponse<IEntryAnalysis>> {
        if (!Number.isInteger(journalId) || !Number.isInteger(userId)) {
            throw new BadRequestException(ErrorMessagesEnum.BadRequest);
        }

        const getEntryAnalysisResponse = (analysis: EntryAnalysis): IEntryAnalysis => ({
            id: analysis.id,
            journalId: analysis.journalId,
            contentHash: analysis.contentHash,
            emotionalTone: analysis.emotionalTone,
            createdAt: analysis.createdAt,
            reflection: analysis.reflection,
            suggestedActions: analysis.suggestedActions,
            summary: analysis.summary,
            themes: analysis.themes,
            aiModel: analysis.aiModel,
        });

        const journal = await this._journalRepository.findOneByJournalId(
            journalId,
            userId,
        );

        if (!journal) {
            throw new NotFoundException(ErrorMessagesEnum.FailedDbOp);
        }

        const journalContent = this._extractJournalText(journal.content);

        const currentHash = createContentHash(journalContent);

        const existingAnalysis = await this._entryAnalysisRepository.findOneByJournalId(
            journal.id,
            currentHash,
        );

        if (existingAnalysis) {
            return {
                status: ResponseStatus.Success,
                message: SuccessMessagesEnum.EntryAnalysisExisting,
                data: getEntryAnalysisResponse(existingAnalysis),
            };
        }

        const prompt = ENTRY_ANALYSIS_SYSTEM_PROMPT
            .replace('{theme_taxonomy}', JSON.stringify(ANALYSIS_THEMES))
            .replace('{emotional_tone_taxonomy}', JSON.stringify(EMOTIONAL_TONES));

        const result = await this._aiTextGenerator.generate({
            messages: [
                {
                    role: AIMessageRole.System,
                    content: prompt,
                },
                {
                    role: AIMessageRole.User,
                    content: journalContent,
                },
            ],
            options: {
                temperature: 0.3,
                maxTokens: 1_000,
            },
        });

        let analysisContent: IEntryAnalysisContentApiResponse;

        try {
            analysisContent = JSON.parse(result.content);
        } catch {
            throw new InternalServerErrorException(
                ErrorMessagesEnum.EntryAnalysisParseFailed,
            );
        }

        const savedAnalysis = await this._entryAnalysisRepository.create({
            journalId: journal.id,
            contentHash: currentHash,
            summary: analysisContent.summary,
            themes: analysisContent.themes,
            emotionalTone: analysisContent.emotionalTone,
            reflection: analysisContent.reflection,
            suggestedActions: analysisContent.suggestedActions,
            aiModel: result.model,
        });

        await this._insightAggregationService.incrementPendingEntries(userId);

        // Trigger aggregation in the background
        this._insightAggregationService
            .maybeAggregate(userId)
            .catch((error) => {
                console.error(
                    `Insight aggregation failed for user ${userId}`,
                    error.stack,
                );
            });

        void this._insightMilestoneService
            .evaluateEligibility(
                userId,
                InsightGenerationTriggerReason.EntryAnalysisCompleted,
            )
            .then(async (eligibility) => {
                const reservation =
                    await this._insightMilestoneService.reserveGeneration(
                    userId,
                    eligibility,
                    InsightGenerationTriggerReason.EntryAnalysisCompleted,
                    );
                if (reservation.reserved && reservation.runId) {
                    await this._insightGenerationService.processReservedRun(
                        reservation.runId,
                        userId,
                        eligibility.snapshot.latestSuccessfulGenerationCheckpoint,
                    );
                }
            })
            .catch((error) => {
                console.error(
                    `Insight eligibility evaluation failed for user ${userId}`,
                    error instanceof Error ? error.stack : error,
                );
            });
            
        return {
            status: ResponseStatus.Success,
            message: SuccessMessagesEnum.EntryAnalysisGenerated,
            data: getEntryAnalysisResponse(savedAnalysis),
        };
    }

    async getEntryAnalysisByTagsandUserId(userId: number, tags: string[]): Promise<IEntryAnalysis[]> {
        return await this._entryAnalysisRepository.findMatchingTagsByUserId(userId, tags);
    }

    private _extractJournalText(content: JournalContentType | null | undefined): string {
        const visited = new Set<object>();
        const texts: string[] = [];

        const walk = (node: Record<string, unknown> | null | undefined): void => {
            if (!node || typeof node !== 'object') {
                return;
            }

            if (visited.has(node)) {
                return;
            }

            visited.add(node);

            if (typeof node['text'] === 'string') {
                texts.push(node['text']);
            }

            if (Array.isArray(node['content'])) {
                for (const child of node['content']) {
                    if (child && typeof child === 'object' && !Array.isArray(child)) {
                        walk(child as Record<string, unknown>);
                    }
                }
            }
        };

        walk(content as Record<string, unknown> | null | undefined);

        return texts.join(' ').trim();
    }
}

