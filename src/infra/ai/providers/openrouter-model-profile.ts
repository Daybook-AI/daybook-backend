import type { IAICompletionOptions } from '../interfaces/ai-completion.types';

const efforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'default'] as const;
type ReasoningEffort = (typeof efforts)[number];

interface GenerationSettings {
    reasoningEffort?: ReasoningEffort;
    maxTokens?: number;
}

interface ModelProfile extends GenerationSettings {
    operations?: Record<string, GenerationSettings>;
}

const journalAnalysis: GenerationSettings = { maxTokens: 2400, reasoningEffort: 'low' };

const intellect4: ModelProfile = {
    reasoningEffort: 'low',
    operations: {
        'chat.tags': { maxTokens: 768 },
        'chat.title': { maxTokens: 512 },
        'chat.reply': { maxTokens: 2048 },
        'chat.summary.update': { maxTokens: 1600 },
        'chat.summary.compress': { maxTokens: 1800 },
        'journal.analysis': journalAnalysis,
        'journal.memory': { maxTokens: 2000 },
        'insight.generate': { maxTokens: 3500 },
    },
};

const defaults: Record<string, ModelProfile> = {
    'prime-intellect/intellect-4': intellect4,
    'prime-intellect/intellect-4:free': intellect4,
    'openrouter/free': {
        operations: {
            'chat.reply': { maxTokens: 2048, reasoningEffort: 'low' },
            'journal.analysis': journalAnalysis,
        },
    },
};

function isObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateSettings(value: unknown, location: string, profile = false): GenerationSettings {
    if (!isObject(value)) throw new Error(`${location} must be an object.`);
    for (const key of Object.keys(value)) {
        if (key !== 'maxTokens' && key !== 'reasoningEffort' && !(profile && key === 'operations')) {
            throw new Error(`${location} contains an unknown setting.`);
        }
    }
    const { maxTokens, reasoningEffort } = value;
    if (
        maxTokens !== undefined &&
        (typeof maxTokens !== 'number' || !Number.isSafeInteger(maxTokens) || maxTokens <= 0)
    ) {
        throw new Error(`${location}.maxTokens must be a positive integer.`);
    }
    if (reasoningEffort !== undefined && !efforts.includes(reasoningEffort as ReasoningEffort)) {
        throw new Error(`${location}.reasoningEffort is invalid.`);
    }
    return {
        ...(maxTokens !== undefined ? { maxTokens: maxTokens as number } : {}),
        ...(reasoningEffort !== undefined ? { reasoningEffort: reasoningEffort as ReasoningEffort } : {}),
    };
}

export function parseModelProfiles(raw?: string): Record<string, ModelProfile> {
    if (!raw?.trim()) return {};
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error('OPENROUTER_MODEL_PROFILES must contain valid JSON.');
    }
    if (!isObject(parsed))
        throw new Error('OPENROUTER_MODEL_PROFILES must contain an object keyed by model ID.');
    return Object.fromEntries(
        Object.entries(parsed).map(([model, value]) => {
            const settings = validateSettings(value, `Profile ${model}`, true);
            const operations = (value as Record<string, unknown>).operations;
            if (operations !== undefined && !isObject(operations))
                throw new Error(`Profile ${model}.operations must be an object.`);
            return [
                model,
                {
                    ...settings,
                    operations: Object.fromEntries(
                        Object.entries(operations ?? {}).map(([operation, settings]) => [
                            operation,
                            validateSettings(settings, `Profile ${model}.${operation}`),
                        ]),
                    ),
                },
            ];
        }),
    );
}

export function resolveModelSettings(
    model: string,
    profiles: Record<string, ModelProfile>,
    options?: IAICompletionOptions,
) {
    const operation = options?.usageOperation ?? '';
    const modelDefault = defaults[model];
    const configured = profiles[model];
    const configuredOperation = configured?.operations?.[operation];
    const defaultOperation = modelDefault?.operations?.[operation];
    const reasoningEffort =
        configuredOperation?.reasoningEffort ??
        configured?.reasoningEffort ??
        defaultOperation?.reasoningEffort ??
        modelDefault?.reasoningEffort;
    const maxTokens =
        configuredOperation?.maxTokens ??
        configured?.maxTokens ??
        Math.max(options?.maxTokens ?? 1000, modelDefault?.maxTokens ?? 0, defaultOperation?.maxTokens ?? 0);
    return {
        max_tokens: maxTokens,
        ...(reasoningEffort && reasoningEffort !== 'default'
            ? { reasoning: { effort: reasoningEffort } }
            : {}),
    };
}
