import { AppLogger } from 'src/core/logging/app-logger';
import { BadRequestException, Inject, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { EntryAnalysis } from 'generated/prisma/client';
import { IResponse } from 'src/core/common/interface';
import { ErrorMessagesEnum } from 'src/core/enums/errors.enum';
import { IEntryAnalysis, IEntryAnalysisAnalytics, IEntryAnalysisContentApiResponse } from 'src/core/interfaces/entry-analysis.interface';
import { extractJournalAnalysisText } from 'src/core/utility/implementation/journal-text-extractor';
import { IEntryAnalysisRepository } from 'src/core/repositories/interface/entry-analysis-repo.interface';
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
    private readonly logger = new AppLogger(EntryAnalysisService.name);
    constructor(
        @Inject(AI_TEXT_GENERATOR)
        private readonly _aiTextGenerator: IAITextGenerator,
        @Inject(JOURNAL_REPOSITORY)
        private readonly _journalRepository: IJournalRepository,
        @Inject(ENTRY_ANALYSIS_REPOSITORY)
        private readonly _entryAnalysisRepository: IEntryAnalysisRepository,
        @Inject(INSIGHT_AGGREGATION_SERVICE)
        private readonly aggregation: IInsightAggregationService,
        @Inject(INSIGHT_MILESTONE_SERVICE)
        private readonly milestone: IInsightMilestoneService,
        @Inject(INSIGHT_GENERATION_SERVICE)
        private readonly generation: IInsightGenerationService,

    ) { }

    async generateAnalysis(journalId: number, userId: number): Promise<IResponse<IEntryAnalysis>> {
        const startedAt = Date.now();

        if (!Number.isInteger(journalId) || journalId <= 0) {
            throw new BadRequestException(ErrorMessagesEnum.InvalidJournalId);
        }

        if (!Number.isInteger(userId) || userId <= 0) {
            throw new BadRequestException(ErrorMessagesEnum.InvalidUserId);
        }

        const getEntryAnalysisResponse = (
            analysis: EntryAnalysis,
            analytics: IEntryAnalysisAnalytics,
        ): IEntryAnalysis => ({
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
            analytics,
        });

        const journal = await this._journalRepository.findOneByJournalId(
            journalId,
            userId,
        );

        if (!journal) {
            throw new NotFoundException(ErrorMessagesEnum.JournalNotFound);
        }

        const journalContent = extractJournalAnalysisText(journal.content);

        if (!journalContent) {
            return {
                status: ResponseStatus.Success,
                message: 'No journal text to analyse.',
            };
        }

        const currentHash = createContentHash(journalContent);

        const existingAnalysis = await this._entryAnalysisRepository.findOneByJournalId(
            journal.id,
            currentHash,
        );

        if (existingAnalysis) {
            this.scheduleInsights(userId);
            return {
                status: ResponseStatus.Success,
                message: 'Existing analysis fetched',
                data: getEntryAnalysisResponse(existingAnalysis, {
                    model: existingAnalysis.aiModel,
                    cacheHit: true,
                    durationMs: Date.now() - startedAt,
                    inputTokens: 0,
                    outputTokens: 0,
                    totalTokens: 0,
                    generatedAt: existingAnalysis.createdAt.toISOString(),
                }),
            };
        }

        const prompt = ENTRY_ANALYSIS_SYSTEM_PROMPT
            .replace('{theme_taxonomy}', JSON.stringify(ANALYSIS_THEMES))
            .replace('{emotional_tone_taxonomy}', JSON.stringify(EMOTIONAL_TONES));

        const result = await this._aiTextGenerator.generate({
            stream: false,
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
                usageOperation: 'journal.analysis',
                usageUserId: userId,
            },
        });

        let analysisContent: IEntryAnalysisContentApiResponse;

        try {
            analysisContent = this._parseAnalysisResponse(result.content);
        } catch {
            throw new InternalServerErrorException(
                'Failed to parse AI analysis response',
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
        this.scheduleInsights(userId);

        const inputTokens = result.inputTokens;
        const outputTokens = result.outputTokens;
        const totalTokens =
            result.usage?.totalTokens ??
            (inputTokens !== undefined || outputTokens !== undefined
                ? (inputTokens ?? 0) + (outputTokens ?? 0)
                : undefined);

        return {
            status: ResponseStatus.Success,
            message: 'Analysis generated successfully',
            data: getEntryAnalysisResponse(savedAnalysis, {
                model: result.model,
                cacheHit: false,
                durationMs: Date.now() - startedAt,
                inputTokens,
                outputTokens,
                totalTokens,
                generatedAt: savedAnalysis.createdAt.toISOString(),
            }),
        };
    }

    async getEntryAnalysisByTagsAndUserId(userId: number, tags: string[]): Promise<IEntryAnalysis[]> {
        return await this._entryAnalysisRepository.findMatchingTagsByUserId(userId, tags);
    }

    private scheduleInsights(userId: number): void {
        void this.generateInsightsIfEligible(userId).catch(error => this.logger.warn('Insight generation could not be scheduled', error));
    }

    private async generateInsightsIfEligible(userId: number): Promise<void> {
        const trigger = InsightGenerationTriggerReason.EntryAnalysisCompleted;
        const eligibility = await this.milestone.evaluateEligibility(userId, trigger);
        if (!eligibility.eligible) return;
        await this.aggregation.aggregateUserContext(userId, true);
        const reservation = await this.milestone.reserveGeneration(userId, eligibility, trigger);
        if (reservation.reserved && reservation.runId !== null) {
            await this.generation.processReservedRun(reservation.runId, userId, eligibility.snapshot.latestSuccessfulGenerationCheckpoint);
        }
    }

    private _parseAnalysisResponse(rawContent: string): IEntryAnalysisContentApiResponse {
        const cleaned = rawContent
            .trim()
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();

        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start < 0 || end <= start) throw new Error('Invalid analysis JSON');
        const analysis = JSON.parse(cleaned.slice(start, end + 1));
        const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
        const validList = (value: unknown, limit: number, allowed?: readonly string[]) =>
            Array.isArray(value) && value.length <= limit &&
            value.every(item => hasText(item) && (!allowed || allowed.includes(item)));

        if (!hasText(analysis.summary) || !hasText(analysis.reflection) ||
            !validList(analysis.themes, 5, ANALYSIS_THEMES) ||
            !validList(analysis.emotionalTone, 4, EMOTIONAL_TONES) ||
            !validList(analysis.suggestedActions, 3)) {
            throw new Error('Invalid analysis fields');
        }
        return analysis;
    }

}

