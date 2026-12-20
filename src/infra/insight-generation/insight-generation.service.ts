import {
    Inject,
    Injectable,
    Logger,
    ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { IAITextGenerator } from 'src/infra/ai/interfaces/ai-text-generator.interface';
import { AI_TEXT_GENERATOR } from 'src/infra/ai/tokens/ai.tokens';
import { INSIGHT_GENERATION_PROMPT } from 'src/infra/ai/prompts/insight-generation.prompt';
import { InsightContextService } from './insight-context.service';
import {
    InsightDecisionProcessor,
} from './insight-decision-processor';
import { InsightResponseValidator } from './insight-response-validator';
import { IInsightGenerationService } from './insight-generation.interface';
import {
    INSIGHT_OUTPUT_TOKEN_BUDGET,
    INSIGHT_PROMPT_VERSION,
} from './insight-generation.config';
import { AIMessageRole } from 'src/core/enums/ai-message-role.enum';
import {
    GenerationStatus,
    InsightRunFailureKind,
} from 'generated/prisma/enums';

@Injectable()
export class InsightGenerationService
    implements IInsightGenerationService
{
    private readonly logger = new Logger(
        InsightGenerationService.name,
    );

    constructor(
        private readonly prisma: PrismaService,
        private readonly contextService: InsightContextService,
        private readonly validator: InsightResponseValidator,
        private readonly processor: InsightDecisionProcessor,
        @Inject(AI_TEXT_GENERATOR)
        private readonly aiGenerator: IAITextGenerator,
    ) {}

    async processReservedRun(
        runId: number,
        userId: number,
        successfulCheckpoint: number,
    ): Promise<void> {
        const workerId = randomUUID();
        const leaseMinutes = this.getPositiveNumber(
            process.env.INSIGHT_RUN_LEASE_MINUTES,
            15,
        );
        const leaseExpiresAt = new Date(
            Date.now() + leaseMinutes * 60 * 1000,
        );
        const claim = await this.prisma.insightGenerationRun.updateMany({
            where: {
                id: runId,
                userId,
                status: GenerationStatus.PENDING,
            },
            data: {
                status: GenerationStatus.PROCESSING,
                workerId,
                startedAt: new Date(),
                leaseExpiresAt,
            },
        });
        if (claim.count !== 1) {
            return;
        }

        const startedAt = Date.now();

        try {
            const context =
                await this.contextService.prepare(
                    userId,
                    successfulCheckpoint,
                );

            await this.prisma.insightGenerationRun.update({
                where: { id: runId },
                data: {
                    contextVersion: context.contextVersion,
                    promptVersion: INSIGHT_PROMPT_VERSION,
                    modelUsed: null,
                },
            });

            let aiResult:
                | Awaited<ReturnType<IAITextGenerator['generate']>>
                | null = null;
            let parsedResponse:
                | ReturnType<InsightResponseValidator['parseJsonResponse']>
                | null = null;
            let recoverableError: Error | null = null;

            for (let attempt = 1; attempt <= 2; attempt++) {
                try {
                    aiResult = await this.aiGenerator.generate({
                        messages: [
                            {
                                role: AIMessageRole.System,
                                content: INSIGHT_GENERATION_PROMPT,
                            },
                            {
                                role: AIMessageRole.User,
                                content: JSON.stringify(context),
                            },
                        ],
                        options: {
                            temperature: 0.2,
                            maxTokens: this.getOutputTokenBudget(),
                            usageOperation: 'insight.generate',
                            responseFormat: { type: 'json_object' },
                        },
                    });
                    recoverableError = null;
                    break;
                } catch (error: unknown) {
                    recoverableError =
                        error instanceof Error
                            ? error
                            : new Error('AI_GENERATION_FAILED');
                    if (attempt < 2) {
                        await this.wait(250 * attempt);
                    }
                }
            }

            if (!aiResult) {
                throw recoverableError ??
                    new ServiceUnavailableException(
                        'AI insight generation failed',
                    );
            }
            parsedResponse =
                this.validator.parseJsonResponse(aiResult.content);

            const availableJournalIds = [
                ...new Set([
                    ...context.evidence.map((item) => item.journalId),
                    ...context.previousInsights.flatMap(
                        (item) => item.evidenceJournalIds,
                    ),
                ]),
            ];
            const validated =
                await this.validator.validate(
                    userId,
                    parsedResponse,
                    availableJournalIds,
                );

            await this.prisma.insightGenerationRun.update({
                where: { id: runId },
                data: {
                    leaseExpiresAt: new Date(
                        Date.now() + leaseMinutes * 60 * 1000,
                    ),
                },
            });

            await this.processor.processAndComplete(validated.decisions, {
                runId,
                userId,
                workerId,
                inputCheckpoint: successfulCheckpoint,
                outputCheckpoint: context.latestAnalysisCheckpoint,
                contextVersion: context.contextVersion,
                promptVersion: INSIGHT_PROMPT_VERSION,
                modelUsed: aiResult.model,
                promptTokens: aiResult.inputTokens,
                completionTokens: aiResult.outputTokens,
                durationMs: Date.now() - startedAt,
                validationErrors: validated.validationErrors,
            });

            this.logger.log(
                `Insight generation completed for user ${userId}: ${validated.decisions.length} validated decisions`,
            );
        } catch (error: unknown) {
            const run = await this.prisma.insightGenerationRun.findUnique({
                where: { id: runId },
                select: {
                    attemptCount: true,
                    maxAttempts: true,
                },
            });
            const message = this.getSafeErrorMessage(error);
            const permanent =
                message === 'INVALID_JSON' ||
                message === 'INVALID_RESPONSE_SCHEMA';
            const retryable =
                !permanent &&
                (run?.attemptCount ?? 1) <
                    (run?.maxAttempts ?? 2);

            await this.prisma.insightGenerationRun.updateMany({
                where: {
                    id: runId,
                    userId,
                    status: GenerationStatus.PROCESSING,
                    workerId,
                },
                data: {
                    status: retryable
                        ? GenerationStatus.RETRYING
                        : GenerationStatus.FAILED,
                    failureKind: retryable
                        ? InsightRunFailureKind.RETRYABLE
                        : InsightRunFailureKind.PERMANENT,
                    errorMessage: message,
                    nextRetryAt: retryable
                        ? new Date(
                            Date.now() +
                                1000 *
                                    Math.pow(
                                        2,
                                        run?.attemptCount ?? 1,
                                    ),
                        )
                        : null,
                    completedAt: retryable
                        ? null
                        : new Date(),
                    leaseExpiresAt: null,
                    durationMs: Date.now() - startedAt,
                },
            });

            this.logger.warn(
                `Insight generation failed for user ${userId}: ${this.getSafeErrorMessage(error)}`,
            );
        }
    }

    private getPositiveNumber(
        value: string | undefined,
        fallback: number,
    ): number {
        const parsed = Number(value);
        return Number.isFinite(parsed) && parsed > 0
            ? parsed
            : fallback;
    }

    private getOutputTokenBudget(): number {
        return this.getPositiveNumber(
            process.env.INSIGHT_OUTPUT_TOKEN_BUDGET,
            INSIGHT_OUTPUT_TOKEN_BUDGET,
        );
    }

    private getSafeErrorMessage(error: unknown): string {
        if (error instanceof Error) {
            if (
                error.message === 'INVALID_JSON' ||
                error.message === 'INVALID_RESPONSE_SCHEMA'
            ) {
                return error.message;
            }
            return 'AI insight generation failed';
        }
        return 'AI insight generation failed';
    }

    private async wait(milliseconds: number): Promise<void> {
        await new Promise((resolve) =>
            setTimeout(resolve, milliseconds),
        );
    }
}
