import { ANALYSIS_THEMES } from 'src/core/common/analysis-taxonamy';

const MAX_TAGS = 3;

export const TAG_EXTRACTION_FORMAT = {
    type: 'json_schema' as const,
    json_schema: {
        name: 'chat_tags',
        strict: true,
        schema: {
            type: 'object',
            properties: {
                tags: {
                    type: 'array',
                    description: 'Distinct journal themes in order of relevance. Use an empty list for unrelated messages.',
                    items: { type: 'string', enum: ANALYSIS_THEMES },
                    maxItems: MAX_TAGS,
                },
            },
            required: ['tags'],
            additionalProperties: false,
        },
    },
};

export function parseChatTags(content: string): string[] {
    const result: unknown = JSON.parse(content);
    if (!result || typeof result !== 'object' || !('tags' in result) || Object.keys(result).length !== 1) {
        throw new Error('Expected an object containing only tags');
    }
    const tags = result.tags;
    if (!Array.isArray(tags) || tags.length > MAX_TAGS ||
        !tags.every(tag => typeof tag === 'string' && (ANALYSIS_THEMES as readonly string[]).includes(tag))) {
        throw new Error('Invalid journal themes');
    }
    return [...new Set<string>(tags)];
}
