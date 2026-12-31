import { ANALYSIS_THEMES } from 'src/core/common/analysis-taxonamy';
import { parseChatTags, TAG_EXTRACTION_FORMAT } from './tag-extraction.schema';

describe('Chat tag extraction', () => {
    it('requests strict, bounded tags from the journal taxonomy', () => {
        const { strict, schema } = TAG_EXTRACTION_FORMAT.json_schema;
        expect(strict).toBe(true);
        expect(schema.additionalProperties).toBe(false);
        expect(schema.required).toEqual(['tags']);
        expect(schema.properties.tags.items.enum).toEqual(ANALYSIS_THEMES);
        expect(schema.properties.tags.maxItems).toBe(3);
    });

    it('accepts empty results and deduplicates themes in relevance order', () => {
        expect(parseChatTags('{"tags":[]}')).toEqual([]);
        expect(parseChatTags('{"tags":["work","discipline","work"]}')).toEqual(['work', 'discipline']);
    });

    it.each([
        '{"tags":',
        '["work"]',
        '{"tags":["unknown_theme"]}',
        '{"tags":["work"],"extra":true}',
        '{"tags":["work","habits","family","discipline"]}',
    ])('rejects invalid output %s', content => {
        expect(() => parseChatTags(content)).toThrow();
    });
});
