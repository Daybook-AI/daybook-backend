import { Inject, Injectable, Logger } from "@nestjs/common";
import { Journal } from "generated/prisma/browser";
import { IUserMemoryProfileRepository } from "src/core/repositories/interface/user-memory-repo.interface";
import { USER_MEMORY_PROFILE_REPOSITORY } from "src/core/tokens/repository.token";
import { extractTextFromJournal } from "src/core/utility/implementation/journal-text-extractor";
import { IAIMessage } from "src/infra/ai/interfaces/ai-completion.types";
import { IAITextGenerator } from "src/infra/ai/interfaces/ai-text-generator.interface";
import { EXTRACT_AND_MERGE_FACTS_PROMPT } from "src/infra/ai/prompts/extract-journal-content.prompt";
import { AI_TEXT_GENERATOR } from "src/infra/ai/tokens/ai.tokens";
import { IUserMemoryService } from "src/infra/user-memory-profile/user-memory-service.interface";
import { AIMessageRole } from "src/core/enums/ai-message-role.enum";

@Injectable()
export class UserMemoryService implements IUserMemoryService {
    private readonly logger = new Logger(UserMemoryService.name);

    constructor(
        @Inject(AI_TEXT_GENERATOR)
        private readonly _aiTextGenerator: IAITextGenerator,
        @Inject(USER_MEMORY_PROFILE_REPOSITORY)
        private readonly _userMemoryProfileRepository: IUserMemoryProfileRepository,
    ) { }

    async extractAndStoreFacts(userId: number, journal: Journal) {
        const existingFacts = await this._userMemoryProfileRepository.getUserMemoryProfileById(userId);

        const plainText = extractTextFromJournal(journal.content);

        const prompt = EXTRACT_AND_MERGE_FACTS_PROMPT
            .replace('{existing_facts}', JSON.stringify(existingFacts?.facts ?? []))
            .replace('{journal_text}', plainText)

        const mergedFacts = await this._extractAndMergeFacts(prompt);

        try {
            await this._userMemoryProfileRepository.updateFactsByUserId(userId, mergedFacts);
        } catch (error) {
            this.logger.error(`Failed to save facts for user ${userId}`, error);
        }
    }

    async getAllFacts(userId: number): Promise<string[]> {
        const userMemoryProfile = await this._userMemoryProfileRepository.getUserMemoryProfileById(userId);
        return userMemoryProfile?.facts ?? [];
    }

    private async _extractAndMergeFacts(prompt: string): Promise<string[]> {
        const messages: IAIMessage[] = [
            {
                role: AIMessageRole.System,
                content: prompt
            }
        ];

        const response = await this._aiTextGenerator.generate({
            messages,
            options: { temperature: 0.1, maxTokens: 800, usageOperation: 'journal.memory' }
        });

        try {
            return this._parseFactsResponse(response.content);
        } catch (error) {
            this.logger.error(`Failed to parse AI response as JSON: ${error instanceof Error ? error.message : 'Unknown error'}`);
            this.logger.debug(`Raw response: ${response.content}`);

            // Fallback: attempt to extract facts from partial/truncated response
            return this._extractFactsFromPartialResponse(response.content);
        }
    }

    private _parseFactsResponse(content: string): string[] {
        let cleaned = content.trim();

        // Remove markdown code fences if present
        cleaned = cleaned.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '');

        const parsed = JSON.parse(cleaned);

        if (!Array.isArray(parsed)) {
            throw new Error('Response is not a JSON array');
        }

        const facts = parsed.filter(item => typeof item === 'string' && item.trim().length > 0);

        if (facts.length === 0) {
            throw new Error('No valid facts found in response');
        }

        return facts;
    }

    private _extractFactsFromPartialResponse(content: string): string[] {
        const facts: string[] = [];

        // Try to find quoted strings in the content
        const stringMatches = content.match(/"([^"\\]|\\.)*"/g);

        if (stringMatches) {
            for (const match of stringMatches) {
                try {
                    // JSON.parse handles escaped characters properly
                    const fact = JSON.parse(match);
                    if (typeof fact === 'string' && fact.trim().length > 10) {
                        facts.push(fact.trim());
                    }
                } catch {
                    // Skip malformed strings
                }
            }
        }

        if (facts.length > 0) {
            this.logger.warn(`Recovered ${facts.length} facts from malformed response`);
            return facts;
        }

        // Last resort: try to parse as a single fact if it looks like one
        const trimmed = content.trim();
        if (trimmed.length > 10 && !trimmed.startsWith('[') && !trimmed.startsWith('{')) {
            return [trimmed];
        }

        throw new Error('Unable to extract any facts from response');
    }
}
