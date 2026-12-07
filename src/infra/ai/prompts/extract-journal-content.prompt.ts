export const EXTRACT_JOURNAL_CONTENT_PROMPT = `Extract 1-3 key persistent facts about the user from this journal entry.
Focus on: identity, preferences, goals, health, relationships, work.
Return ONLY a valid JSON array of strings. No extra text, no markdown, no explanation.
Example: ["User works as a software engineer", "User struggles with procrastination", "User enjoys hiking on weekends"]
Be concise. Each fact should be a complete sentence.`;

export const EXTRACT_AND_MERGE_FACTS_PROMPT = `You are maintaining a user's long-term memory. You have their existing facts and a new journal entry.

Existing facts (may be empty):
{existing_facts}

New journal entry:
{journal_text}

Task: Extract 1-3 new key persistent facts from the new journal entry, then return the COMPLETE merged list of facts (existing + new - duplicates).

Rules:
- Merge semantically similar facts (keep the more specific/updated version)
- Remove duplicates, outdated, or trivial facts
- Maximum 15 facts total in final list
- Prioritize: recent changes > specific details > general preferences > old facts
- Return ONLY a valid JSON array of strings. No extra text, no markdown, no explanation.
- Each fact: one complete, concise sentence.`;
