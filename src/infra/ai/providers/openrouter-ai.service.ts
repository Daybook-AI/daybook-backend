import {
    Injectable,
    Logger,
    ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

import type {
    IAICompletionRequest,
    IAICompletionResult,
    IAIStreamChunk,
    IAIUsage,
} from '../interfaces/ai-completion.types';
import type { IAITextGenerator } from '../interfaces/ai-text-generator.interface';
import { parseModelProfiles, resolveModelSettings } from './openrouter-model-profile';
import { EmptyAIResponseError } from './empty-ai-response.error';

const DEFAULT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';

interface OpenRouterUsage {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } | null;
    completion_tokens_details?: { reasoning_tokens?: number } | null;
    cost?: number;
}

@Injectable()
export class OpenRouterAIService implements IAITextGenerator {
    private readonly logger = new Logger(OpenRouterAIService.name);
    private client?: OpenAI;
    private readonly model: string;
    private readonly modelProfiles: ReturnType<typeof parseModelProfiles>;
    private readonly defaultHeaders: Record<string, string>;

    constructor(private readonly configService: ConfigService) {
        this.model =
            this.configService.get<string>('OPENROUTER_MODEL') || DEFAULT_MODEL;
        this.modelProfiles = parseModelProfiles(this.configService.get<string>('OPENROUTER_MODEL_PROFILES'));

        const siteUrl = this.configService.get<string>('OPENROUTER_SITE_URL');
        const appName =
            this.configService.get<string>('OPENROUTER_APP_NAME') ?? 'Daybook AI';
        this.defaultHeaders = {};

        if (siteUrl) {
            this.defaultHeaders['HTTP-Referer'] = siteUrl;
        }
        if (appName) {
            this.defaultHeaders['X-OpenRouter-Title'] = appName;
        }
    }

    async generate(request: IAICompletionRequest): Promise<IAICompletionResult> {
        try {
            const response = await this.getClient().chat.completions.create({
                ...this.requestParameters(request),
                stream: false,
            });

            const usage = this.readUsage(response.usage);
            this.logUsage(request, response.model || this.model, response.usage, usage);
            const content = response.choices[0]?.message?.content;

            if (typeof content !== 'string' || !content.trim()) {
                throw new EmptyAIResponseError(response.model || this.model, response.usage?.prompt_tokens,
                    response.usage?.completion_tokens, usage, response.choices[0]?.finish_reason);
            }

            return {
                content,
                model: response.model || this.model,
                inputTokens: response.usage?.prompt_tokens,
                outputTokens: response.usage?.completion_tokens,
                usage,
            };
        } catch (error: unknown) {
            if (error instanceof ServiceUnavailableException) {
                throw error;
            }

            this.logger.warn(
                `AI provider request failed: ${this.getErrorType(error)}`,
            );

            throw this.unavailable(error);
        }
    }

    async *generateStream(
        request: IAICompletionRequest,
        signal?: AbortSignal,
    ): AsyncGenerator<IAIStreamChunk> {
        try {
            const stream = await this.getClient().chat.completions.create(
                {
                    ...this.requestParameters(request),
                    stream: true,
                    stream_options: { include_usage: true },
                },
                { signal },
            );

            let resolvedModel = this.model;
            let inputTokens: number | undefined;
            let outputTokens: number | undefined;
            let totalTokens: number | undefined;
            let reportedUsage: OpenRouterUsage | undefined;
            let emittedAnyText = false;
            let finishReason: string | null | undefined;

            for await (const chunk of stream) {
                if (signal?.aborted) {
                    break;
                }

                if (chunk.model) {
                    resolvedModel = chunk.model;
                }

                if (chunk.usage) {
                    reportedUsage = chunk.usage;
                    inputTokens = chunk.usage.prompt_tokens;
                    outputTokens = chunk.usage.completion_tokens;
                    totalTokens = chunk.usage.total_tokens;
                }

                const delta = chunk.choices[0]?.delta?.content;
                finishReason = chunk.choices[0]?.finish_reason ?? finishReason;
                if (typeof delta === 'string' && delta.length > 0) {
                    emittedAnyText = true;
                    yield { type: 'delta', text: delta };
                }
            }

            const usage = this.readUsage(reportedUsage);
            this.logUsage(request, resolvedModel, reportedUsage, usage);
            if (!emittedAnyText && !signal?.aborted) {
                throw new EmptyAIResponseError(resolvedModel, inputTokens, outputTokens, usage, finishReason);
            }

            yield {
                type: 'done',
                model: resolvedModel,
                inputTokens,
                outputTokens,
                totalTokens,
                usage,
            };
        } catch (error: unknown) {
            if (signal?.aborted) {
                return;
            }

            if (error instanceof ServiceUnavailableException) {
                throw error;
            }

            this.logger.warn(
                `AI provider stream failed: ${this.getErrorType(error)}`,
            );

            throw this.unavailable(error);
        }
    }

    private requestParameters(request: IAICompletionRequest) {
        return {
            model: this.model,
            messages: request.messages,
            temperature: request.options?.temperature ?? 0.3,
            ...resolveModelSettings(this.model, this.modelProfiles, request.options),
            ...(request.options?.responseFormat ? { response_format: request.options.responseFormat } : {}),
        };
    }

    private readUsage(raw?: OpenRouterUsage | null): IAIUsage | undefined {
        if (!raw) return undefined;
        return {
            totalTokens: raw.total_tokens,
            cachedInputTokens: raw.prompt_tokens_details?.cached_tokens,
            cacheWriteTokens: raw.prompt_tokens_details?.cache_write_tokens,
            reasoningTokens: raw.completion_tokens_details?.reasoning_tokens,
            cost: raw.cost,
        };
    }

    private logUsage(request: IAICompletionRequest, model: string, raw?: OpenRouterUsage | null, usage?: IAIUsage): void {
        if (!request.options?.usageOperation) return;
        this.logger.log(JSON.stringify({
            operation: request.options.usageOperation,
            conversationId: request.options.usageConversationId,
            model,
            inputTokens: raw?.prompt_tokens,
            outputTokens: raw?.completion_tokens,
            ...usage,
        }));
    }

    private getErrorType(error: unknown): string {
        const name = error instanceof Error ? error.name : 'UnknownError';
        const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
        return typeof status === 'number' ? `${name} (HTTP ${status})` : name;
    }

    private unavailable(error: unknown): ServiceUnavailableException {
        const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
        return new ServiceUnavailableException(status === 429
            ? 'The AI provider is temporarily rate-limited. Please try again shortly.'
            : 'AI analysis is temporarily unavailable. Please try again.');
    }

    private getClient(): OpenAI {
        if (this.client) {
            return this.client;
        }

        const apiKey = this.configService.get<string>('OPENROUTER_API_KEY');

        if (!apiKey) {
            throw new ServiceUnavailableException(
                'OpenRouter is not configured. Set OPENROUTER_API_KEY to enable it.',
            );
        }

        this.client = new OpenAI({
            apiKey,
            baseURL: 'https://openrouter.ai/api/v1',
            timeout: 60_000,
            maxRetries: 0,
            ...(Object.keys(this.defaultHeaders).length > 0
                ? { defaultHeaders: this.defaultHeaders }
                : {}),
        });

        return this.client;
    }
}
