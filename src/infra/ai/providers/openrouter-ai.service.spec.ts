import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import OpenAI from 'openai';

import type { IAICompletionRequest } from '../interfaces/ai-completion.types';
import { OpenRouterAIService } from './openrouter-ai.service';
import { AIMessageRole } from 'src/core/enums/ai-message-role.enum';
import { AIProviderUnavailableError } from './ai-provider-unavailable.error';

jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));

jest.mock('openai', () => ({
    __esModule: true,
    default: jest.fn().mockImplementation(() => ({
        chat: {
            completions: {
                create: jest.fn(),
            },
        },
    })),
}));

const apiKey = 'openrouter-test-key';
const model = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const request: IAICompletionRequest = {
    messages: [{ role: AIMessageRole.User, content: 'Test prompt' }],
};
const requestOptions = expect.objectContaining({ signal: expect.any(AbortSignal) });

function createService(config: Record<string, string | undefined> = {}) {
    const configService = {
        get: jest.fn((key: string) => config[key]),
    } as unknown as ConfigService;
    const createCompletion = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    jest.mocked(OpenAI).mockImplementation(() => ({
        chat: {
            completions: {
                create: createCompletion,
            },
        },
    }) as unknown as jest.Mocked<OpenAI>);
    const service = new OpenRouterAIService(configService);

    return { service, createCompletion };
}

describe('OpenRouter journal analysis fallback', () => {
    const primary = 'prime-intellect/intellect-4:free';
    const fallback = 'openrouter/free';
    const analysis = {
        ...request,
        options: { usageOperation: 'journal.analysis', temperature: 0.3, maxTokens: 1000 },
    };
    const limited = {
        status: 429,
        error: { metadata: { limit_source: 'upstream_provider_shared_pool' } },
    };
    const completion = {
        model: 'selected-model:free',
        choices: [{ message: { content: 'Test analysis' } }],
        usage: { prompt_tokens: 120, completion_tokens: 50, total_tokens: 170 },
    };
    function setup(configured: string | undefined = fallback) {
        return createService({
            OPENROUTER_API_KEY: apiKey,
            OPENROUTER_MODEL: primary,
            OPENROUTER_CHAT_FALLBACK_MODEL: configured,
            OPENROUTER_MODEL_PROFILES: JSON.stringify({
                [fallback]: { operations: { 'journal.analysis': { maxTokens: 1500 } } },
            }),
        });
    }

    it('uses only the primary on success', async () => {
        const { service, createCompletion } = setup();
        createCompletion.mockResolvedValue({ ...completion, model: primary });
        await expect(service.generate(analysis)).resolves.toMatchObject({ model: primary });
        expect(createCompletion).toHaveBeenCalledTimes(1);
        expect(createCompletion).toHaveBeenCalledWith(expect.objectContaining({ model: primary }), requestOptions);
    });

    it('reuses messages and applies the fallback profile, resolved model and usage', async () => {
        const { service, createCompletion } = setup();
        createCompletion.mockRejectedValueOnce(limited).mockResolvedValueOnce(completion);
        await expect(service.generate(analysis)).resolves.toMatchObject({
            model: completion.model, inputTokens: 120, outputTokens: 50, usage: { totalTokens: 170 },
        });
        expect(createCompletion).toHaveBeenCalledTimes(2);
        expect(createCompletion).toHaveBeenNthCalledWith(1, expect.objectContaining({
            model: primary, messages: request.messages, stream: false, temperature: 0.3, max_tokens: 2400,
        }), requestOptions);
        expect(createCompletion).toHaveBeenNthCalledWith(2, expect.objectContaining({
            model: fallback, messages: request.messages, stream: false, temperature: 0.3, max_tokens: 1500,
        }), requestOptions);
    });

    it('uses the fallback ID when the router omits the resolved model', async () => {
        const { service, createCompletion } = createService({
            OPENROUTER_API_KEY: apiKey,
            OPENROUTER_MODEL: primary,
            OPENROUTER_CHAT_FALLBACK_MODEL: fallback,
        });
        createCompletion.mockRejectedValueOnce(limited).mockResolvedValueOnce({ ...completion, model: undefined });
        await expect(service.generate(analysis)).resolves.toMatchObject({ model: fallback });
        expect(createCompletion).toHaveBeenNthCalledWith(2, expect.objectContaining({
            model: fallback, stream: false, max_tokens: 2400, reasoning: { effort: 'low' },
        }), requestOptions);
    });

    it('stops after a second rate limit and reports service unavailable', async () => {
        const { service, createCompletion } = setup();
        createCompletion.mockRejectedValue(limited);
        await expect(service.generate(analysis)).rejects.toBeInstanceOf(ServiceUnavailableException);
        expect(createCompletion).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['daily quota', { status: 429, error: { metadata: { limit_source: 'openrouter_free_tier_daily' } } }],
        ['minute quota', { status: 429, error: { metadata: { limit_source: 'openrouter_free_tier_per_minute' } } }],
        ['unspecified limit', { status: 429 }],
        ['other upstream failure', { ...limited, status: 500 }],
    ])('does not switch models for %s', async (_, error) => {
        const { service, createCompletion } = setup();
        createCompletion.mockRejectedValue(error);
        await expect(service.generate(analysis)).rejects.toBeInstanceOf(ServiceUnavailableException);
        expect(createCompletion.mock.calls.length).toBeGreaterThan(0);
        for (const [parameters] of createCompletion.mock.calls) expect(parameters).toMatchObject({ model: primary });
    });

    it.each(['', primary])('avoids a missing or identical fallback (%s)', async configured => {
        const { service, createCompletion } = setup(configured);
        createCompletion.mockRejectedValue(limited);
        await expect(service.generate(analysis)).rejects.toBeInstanceOf(ServiceUnavailableException);
        expect(createCompletion.mock.calls.length).toBeGreaterThan(0);
        for (const [parameters] of createCompletion.mock.calls) expect(parameters).toMatchObject({ model: primary });
    });

    it('does not apply the journal fallback to background tag extraction', async () => {
        const { service, createCompletion } = setup();
        createCompletion.mockRejectedValue(limited);
        await expect(service.generate({ ...request, options: { usageOperation: 'chat.tags' } }))
            .rejects.toBeInstanceOf(ServiceUnavailableException);
        expect(createCompletion.mock.calls.length).toBeGreaterThan(0);
        for (const [parameters] of createCompletion.mock.calls) expect(parameters).toMatchObject({ model: primary });
    });
});

describe('OpenRouterAIService', () => {
    it.each([
        [{ status: 402 }, 'quota'],
        [{ status: 429, error: { metadata: { limit_source: 'openrouter_free_tier_daily', retry_after_seconds: 120 } } }, 'quota'],
        [{ status: 429, headers: new Headers({ 'retry-after': '7' }) }, 'rate_limit'],
        [{ status: 408 }, 'timeout'],
        [{ status: 503 }, 'unavailable'],
    ])('returns a safe failure category for %s', async (failure, kind) => {
        const { service, createCompletion } = createService({ OPENROUTER_API_KEY: apiKey });
        createCompletion.mockRejectedValue(failure);
        const error = await service.generate(request).catch((value: unknown) => value);
        expect(error).toBeInstanceOf(AIProviderUnavailableError);
        expect(error).toMatchObject({ kind });
        if (kind === 'quota' && 'error' in failure) expect(error).toMatchObject({ retryAfterSeconds: 120 });
        if (kind === 'rate_limit') expect(error).toMatchObject({ retryAfterSeconds: 7 });
    });
    afterEach(() => {
        jest.clearAllMocks();
    });

    it('uses the independent OpenRouter key, endpoint, model, and optional headers', async () => {
        const { service, createCompletion } = createService({
            OPENROUTER_API_KEY: apiKey,
            OPENROUTER_MODEL: model,
            OPENROUTER_SITE_URL: 'https://daybook.example',
            OPENROUTER_APP_NAME: 'Daybook AI',
            NVIDIA_API_KEY: 'must-not-be-used',
        });
        createCompletion.mockResolvedValue({
            model,
            choices: [{ message: { content: 'Generated response' } }],
        });

        await service.generate(request);

        expect(jest.mocked(OpenAI)).toHaveBeenCalledWith(expect.objectContaining({
            apiKey,
            baseURL: 'https://openrouter.ai/api/v1',
            timeout: 60_000,
            maxRetries: 0,
            defaultHeaders: {
                'HTTP-Referer': 'https://daybook.example',
                'X-OpenRouter-Title': 'Daybook AI',
            },
        }));
    });

    it('requests compatible providers and response healing for non-streaming schemas', async () => {
        const { service, createCompletion } = createService({ OPENROUTER_API_KEY: apiKey });
        const responseFormat = {
            type: 'json_schema' as const,
            json_schema: {
                name: 'empty_object',
                strict: true,
                schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
            },
        };
        createCompletion.mockResolvedValue({ choices: [{ message: { content: '{}' } }] });
        await service.generate({ ...request, options: { responseFormat } });
        expect(createCompletion).toHaveBeenCalledWith(expect.objectContaining({
            stream: false,
            response_format: responseFormat,
            provider: { require_parameters: true },
            plugins: [{ id: 'response-healing' }],
        }), requestOptions);
    });

    it('maps completion content, model, and token usage', async () => {
        const { service, createCompletion } = createService({
            OPENROUTER_API_KEY: apiKey,
        });
        createCompletion.mockResolvedValue({
            model,
            choices: [{ message: { content: 'Generated response' } }],
            usage: {
                prompt_tokens: 12, completion_tokens: 8, total_tokens: 20,
                completion_tokens_details: { reasoning_tokens: 5 },
            },
        });

        await expect(service.generate(request)).resolves.toEqual({
            content: 'Generated response',
            model,
            inputTokens: 12,
            outputTokens: 8,
            usage: { totalTokens: 20, reasoningTokens: 5 },
        });
        expect(createCompletion).toHaveBeenCalledWith(expect.objectContaining({
            model,
            messages: request.messages,
            stream: false,
        }), requestOptions);
    });

    it.each([null, '', '   '])(
        'rejects empty or malformed response content (%s)',
        async (content) => {
            const { service, createCompletion } = createService({
                OPENROUTER_API_KEY: apiKey,
            });
            createCompletion.mockResolvedValue({
                choices: [{ message: { content } }],
            });

            await expect(service.generate(request)).rejects.toBeInstanceOf(
                ServiceUnavailableException,
            );
        },
    );

    it.each([
        ['invalid schema', Object.assign(new Error('Invalid JSON schema'), { status: 400 })],
        ['unsupported provider', Object.assign(new Error('No compatible endpoint'), { status: 404 })],
        ['API error', Object.assign(new Error('API error'), { name: 'APIError' })],
        ['rate limit', Object.assign(new Error('Rate limited'), { name: 'RateLimitError' })],
        ['timeout', Object.assign(new Error('Timed out'), { name: 'APIConnectionTimeoutError' })],
    ])('maps %s failures to a service-unavailable error', async (_, error) => {
        const { service, createCompletion } = createService({
            OPENROUTER_API_KEY: apiKey,
        });
        createCompletion.mockRejectedValue(error);

        await expect(service.generate(request)).rejects.toBeInstanceOf(
            ServiceUnavailableException,
        );
    });

    it('requires an OpenRouter API key rather than falling back to NVIDIA credentials', async () => {
        const { service } = createService({
            NVIDIA_API_KEY: 'nvidia-only-key',
        });

        await expect(service.generate(request)).rejects.toThrow(
            'OpenRouter is not configured',
        );
        expect(jest.mocked(OpenAI)).not.toHaveBeenCalled();
    });
});
