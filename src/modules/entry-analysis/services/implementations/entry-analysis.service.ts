import { BadRequestException, Inject, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { EntryAnalysis } from 'generated/prisma/client';
import { IResponse } from 'src/core/common/interface';
import { ErrorMessagesEnum } from 'src/core/enums/errors.enum';
import { IEntryAnalysis, IEntryAnalysisAnalytics, IEntryAnalysisContentApiResponse } from 'src/core/interfaces/entry-analysis.interface';
import { JournalContentType } from 'src/core/interfaces/journal.interface';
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
    constructor(
        @Inject(AI_TEXT_GENERATOR)
        private readonly _aiTextGenerator: IAITextGenerator,
        @Inject(JOURNAL_REPOSITORY)
        private readonly _journalRepository: IJournalRepository,
        @Inject(ENTRY_ANALYSIS_REPOSITORY)
        private readonly _entryAnalysisRepository: IEntryAnalysisRepository,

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

            const journalContent = this._extractJournalText(journal.content);

            const currentHash = createContentHash(journalContent);

            const existingAnalysis = await this._entryAnalysisRepository.findOneByJournalId(
                journal.id,
                currentHash,
            );

            if (existingAnalysis) {
                return {
                    status: 'success',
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
                messages: [
                    {
                        role: 'system',
                        content: prompt,
                    },
                    {
                        role: 'user',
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

            const inputTokens = result.inputTokens;
            const outputTokens = result.outputTokens;
            const totalTokens =
                result.usage?.totalTokens ??
                (inputTokens !== undefined || outputTokens !== undefined
                    ? (inputTokens ?? 0) + (outputTokens ?? 0)
                    : undefined);

            return {
                status: 'success',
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

    async getEntryAnalysisByTagsAndUserId(userId: number, tags: string[]): Promise < IEntryAnalysis[] > {
            return await this._entryAnalysisRepository.findMatchingTagsByUserId(userId, tags);
        }

    private _parseAnalysisResponse(rawContent: string): IEntryAnalysisContentApiResponse {
        const cleaned = rawContent
            .trim()
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();

        try {
            return JSON.parse(cleaned) as IEntryAnalysisContentApiResponse;
        } catch {
            const firstBrace = cleaned.indexOf('{');
            const lastBrace = cleaned.lastIndexOf('}');
            if (firstBrace !== -1 && lastBrace > firstBrace) {
                return JSON.parse(
                    cleaned.slice(firstBrace, lastBrace + 1),
                ) as IEntryAnalysisContentApiResponse;
            }
            throw new Error('Invalid JSON');
        }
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

