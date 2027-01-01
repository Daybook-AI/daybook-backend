import { AppLogger } from 'src/core/logging/app-logger';
import { Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

import type {
    IAICompletionRequest,
    IAICompletionResult,
    IAIGenerationRequest,
    IAIStreamChunk,
    IAIStreamRequest,
    IAIUsage,
} from '../interfaces/ai-completion.types';
import type { IAITextGenerator } from '../interfaces/ai-text-generator.interface';
import { parseModelProfiles, resolveModelSettings } from './openrouter-model-profile';
import { EmptyAIResponseError } from './empty-ai-response.error';
import { withAIRetry } from './ai-retry-policy';
import { AIProviderUnavailableError } from './ai-provider-unavailable.error';
import { AIUsageRecorder } from '../ai-usage-recorder';
import { MonitoringTelemetry } from 'src/monitoring/monitoring-telemetry.service';

const DEFAULT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';

interface OpenRouterUsage {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } | null;
    completion_tokens_details?: { reasoning_tokens?: number } | null;
    cost?: number;
}

interface OpenRouterErrorDetails {
    status?: number;
    headers?: Headers;
    error?: {
        metadata?: { limit_source?: string; retry_after_seconds?: number };
    };
}

@Injectable()
export class OpenRouterAIService implements IAITextGenerator {
    private readonly logger = new AppLogger(OpenRouterAIService.name);
    private client?: OpenAI;
    private readonly model: string;
    private readonly fallbackModel?: string;
    private readonly modelProfiles: ReturnType<typeof parseModelProfiles>;
    private readonly defaultHeaders: Record<string, string>;
    private healthCheck?: Promise<boolean>;
    private healthCache?: { available: boolean; expiresAt: number };
    private generationUnavailableUntil = 0;

    constructor(
        private readonly configService: ConfigService,
        @Optional() private readonly usageRecorder?: AIUsageRecorder,
        @Optional() private readonly monitoring?: MonitoringTelemetry,
    ) {
        this.model =
            this.configService.get<string>('OPENROUTER_MODEL') || DEFAULT_MODEL;
        const fallback = this.configService.get<string>('OPENROUTER_CHAT_FALLBACK_MODEL')?.trim();
        this.fallbackModel = fallback && fallback !== this.model ? fallback : undefined;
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

    async isAvailable(): Promise<boolean> {
        if (Date.now() < this.generationUnavailableUntil) return false;
        if (this.healthCache && Date.now() < this.healthCache.expiresAt) {
            return this.healthCache.available;
        }

        if (!this.healthCheck) {
            const cacheAtCheckStart = this.healthCache;
            this.healthCheck = this.checkProvider().then((available) => {
                // A completed generation may have supplied newer health evidence while checking the key.
                if (this.healthCache !== cacheAtCheckStart) return this.healthCache?.available ?? available;
                this.healthCache = { available, expiresAt: Date.now() + 60_000 };
                return available;
            }).finally(() => { this.healthCheck = undefined; });
        }

        const available = await this.healthCheck;
        return available && Date.now() >= this.generationUnavailableUntil;
    }

    private async checkProvider(): Promise<boolean> {
        try {
            const result = await this.getClient().get<{
                data: {
                    limit_remaining?: number | null;
                    free_model_daily_requests?: { remaining?: number };
                };
            }>(
                '/key', { timeout: 8_000 },
            );
            const remainingFreeRequests = result.data?.free_model_daily_requests?.remaining;
            const freeQuotaExhausted = (this.model.endsWith(':free') || this.model === 'openrouter/free') &&
                remainingFreeRequests != null && remainingFreeRequests <= 0;
            return !!result.data && !freeQuotaExhausted &&
                (result.data.limit_remaining == null || result.data.limit_remaining > 0);
        } catch {
            return false;
        }
    }

    private isBackgroundOperation(operation?: string): boolean {
        return operation === 'chat.tags' || operation === 'chat.title' ||
            operation === 'chat.summary.update' || operation === 'chat.summary.compress' || operation === 'journal.memory';
    }

    private recordGenerationFailure(error: unknown, operation?: string): void {
        this.monitoring?.record(operation, false);
        if (error instanceof EmptyAIResponseError) return;
        const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
        const source = (error as OpenRouterErrorDetails | null)?.error?.metadata?.limit_source;
        const accountLimited = status === 401 || status === 402 || status === 403 ||
            source?.startsWith('openrouter_free_tier_');
        if (this.isBackgroundOperation(operation) && !accountLimited) return;
        if (error instanceof ServiceUnavailableException || status === undefined || status === 401 ||
            status === 402 || status === 403 || status === 404 || status === 429 ||
            (typeof status === 'number' && status >= 500)) {
            this.generationUnavailableUntil = Date.now() + 15_000;
        }
    }

    private recordGenerationSuccess(operation?: string): void {
        this.monitoring?.record(operation, true);
        if (this.isBackgroundOperation(operation)) return;
        this.generationUnavailableUntil = 0;
        this.healthCache = { available: true, expiresAt: Date.now() + 60_000 };
    }

    async generate(request: IAICompletionRequest): Promise<IAICompletionResult> {
        try {
            const { response, requestedModel } = await this.createCompletion(request);
            const model = response.model || requestedModel;
            const usage = this.readUsage(response.usage);
            await this.logUsage(request, model, response.usage, usage);
            const content = response.choices[0]?.message?.content;

            if (typeof content !== 'string' || !content.trim()) {
                throw new EmptyAIResponseError(model, response.usage?.prompt_tokens,
                    response.usage?.completion_tokens, usage, response.choices[0]?.finish_reason);
            }

            this.recordGenerationSuccess(request.options?.usageOperation);
            return {
                content,
                model,
                inputTokens: response.usage?.prompt_tokens,
                outputTokens: response.usage?.completion_tokens,
                usage,
            };
        } catch (error: unknown) {
            this.recordGenerationFailure(error, request.options?.usageOperation);
            if (error instanceof ServiceUnavailableException) {
                throw error;
            }

            this.logger.warn(
                `AI provider request failed (${request.options?.usageOperation ?? 'generation'}): ${this.getErrorType(error)}`,
            );

            throw this.unavailable(error);
        }
    }

    async *generateStream(
        request: IAIStreamRequest,
        signal?: AbortSignal,
    ): AsyncGenerator<IAIStreamChunk> {
        try {
            const { stream, requestedModel } = await this.openStream(request, signal);

            let resolvedModel = requestedModel;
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
                if (finishReason === 'error') {
                    throw new ServiceUnavailableException('The AI provider interrupted the response. Please try again.');
                }
                if (typeof delta === 'string' && delta.length > 0) {
                    emittedAnyText = true;
                    yield { type: 'delta', text: delta };
                }
            }

            const usage = this.readUsage(reportedUsage);
            await this.logUsage(request, resolvedModel, reportedUsage, usage);
            if (!emittedAnyText && !signal?.aborted) {
                throw new EmptyAIResponseError(resolvedModel, inputTokens, outputTokens, usage, finishReason);
            }

            if (!signal?.aborted) this.recordGenerationSuccess(request.options?.usageOperation);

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

            this.recordGenerationFailure(error, request.options?.usageOperation);

            if (error instanceof ServiceUnavailableException) {
                throw error;
            }

            this.logger.warn(
                `AI provider stream failed (${request.options?.usageOperation ?? 'generation'}): ${this.getErrorType(error)}`,
            );

            throw this.unavailable(error);
        }
    }

    private isUpstreamRateLimit(error: unknown): boolean {
        const details = error as OpenRouterErrorDetails | null;
        return details?.status === 429 && details.error?.metadata?.limit_source === 'upstream_provider_shared_pool';
    }

    private async createCompletion(request: IAICompletionRequest) {
        const signal = AbortSignal.timeout(60_000);
        const create = (model: string, requestSignal: AbortSignal) => this.getClient().chat.completions.create({
            ...this.requestParameters(request, model),
            stream: request.stream ?? false,
            ...(request.options?.responseFormat?.type === 'json_schema' ? {
                provider: { require_parameters: true },
                plugins: [{ id: 'response-healing' }],
            } : {}),
        }, { signal: requestSignal });
        try {
            const response = await withAIRetry(s => create(this.model, s), {
                shouldRetry: error => !(request.options?.usageOperation === 'journal.analysis' && this.fallbackModel && this.isUpstreamRateLimit(error)),
                signal, onRetry: ms => this.logger.warn(`Retrying ${request.options?.usageOperation ?? 'generation'} in ${ms}ms.`),
            });
            return { response, requestedModel: this.model };
        } catch (error: unknown) {
            if (request.options?.usageOperation !== 'journal.analysis' || !this.fallbackModel ||
                !this.isUpstreamRateLimit(error)) {
                throw error;
            }
            this.logger.warn(`Journal analysis model ${this.model} is rate-limited upstream; trying configured fallback ${this.fallbackModel}.`);
            return { response: await create(this.fallbackModel, signal), requestedModel: this.fallbackModel };
        }
    }

    private async openStream(request: IAIStreamRequest, signal?: AbortSignal) {
        const deadline = AbortSignal.timeout(60_000);
        const streamSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
        const create = (model: string, requestSignal?: AbortSignal) => this.getClient().chat.completions.create({
            ...this.requestParameters(request, model),
            stream: request.stream,
            stream_options: { include_usage: true },
        }, { signal: requestSignal });
        try {
            const stream = await withAIRetry(s => create(this.model, s), {
                shouldRetry: error => !(request.options?.usageOperation === 'chat.reply' && this.fallbackModel && this.isUpstreamRateLimit(error)),
                signal: streamSignal, onRetry: ms => this.logger.warn(`Stream startup retry in ${ms}ms.`),
            });
            return { stream, requestedModel: this.model };
        } catch (error: unknown) {
            if (!signal?.aborted && request.options?.usageOperation === 'chat.reply' && this.fallbackModel &&
                this.isUpstreamRateLimit(error)) {
                this.logger.warn(`Chat model ${this.model} is rate-limited upstream; trying configured fallback ${this.fallbackModel}.`);
                return { stream: await create(this.fallbackModel, streamSignal), requestedModel: this.fallbackModel };
            }
            throw error;
        }
    }

    private requestParameters(request: IAIGenerationRequest, model = this.model) {
        return {
            model,
            messages: request.messages,
            temperature: request.options?.temperature ?? 0.3,
            ...resolveModelSettings(model, this.modelProfiles, request.options),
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

    private async logUsage(request: IAIGenerationRequest, model: string, raw?: OpenRouterUsage | null, usage?: IAIUsage): Promise<void> {
        if (!request.options?.usageOperation) return;
        await this.usageRecorder?.record(request, model, raw?.prompt_tokens, raw?.completion_tokens, usage);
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
        const source = (error as OpenRouterErrorDetails | null)?.error?.metadata?.limit_source;
        const limitSource = typeof source === 'string' && /^[a-z0-9_]{1,80}$/.test(source) ? `, ${source}` : '';
        return typeof status === 'number' ? `${name} (HTTP ${status}${limitSource})` : name;
    }

    private unavailable(error: unknown): ServiceUnavailableException {
        const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
        const details = error as OpenRouterErrorDetails & { name?: string };
        const source = details?.error?.metadata?.limit_source;
        const header = details?.headers?.get?.('retry-after');
        const rawDelay = details?.error?.metadata?.retry_after_seconds ?? (header ? Number(header) : undefined);
        const retryAfter = typeof rawDelay === 'number' && Number.isFinite(rawDelay) && rawDelay > 0
            ? Math.ceil(rawDelay) : undefined;
        if (status === 429) {
            return new AIProviderUnavailableError(source?.includes('daily') || source?.includes('quota') ? 'quota' : 'rate_limit', retryAfter);
        }
        if (status === 402) return new AIProviderUnavailableError('quota', retryAfter);
        if (details?.name === 'APIConnectionTimeoutError' || details?.name === 'TimeoutError' || status === 408) {
            return new AIProviderUnavailableError('timeout', retryAfter);
        }
        return new AIProviderUnavailableError('unavailable', retryAfter);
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
