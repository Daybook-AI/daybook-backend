import { Injectable } from "@nestjs/common";
import { EntryAnalysis } from "generated/prisma/client";
import { PrismaService } from "src/core/config/prisma/prisma.service";
import { ICreateEntryAnalysis } from "src/core/interfaces/entry-analysis.interface";
import { IEntryAnalysisRepository } from "src/core/repositories/interface/entry-analysis-repo.interface";

@Injectable()
export class EntryAnalysisRepository implements IEntryAnalysisRepository {
    constructor(
        private readonly _prisma: PrismaService
    ) { }

    async create(data: ICreateEntryAnalysis): Promise<EntryAnalysis> {
        try {
            return await this._prisma.entryAnalysis.create({
                data,
            });
        } catch (error: unknown) {
            if (
                typeof error === 'object' &&
                error !== null &&
                'code' in error &&
                error.code === 'P2002'
            ) {
                const existing = await this.findOneByJournalId(
                    data.journalId,
                    data.contentHash,
                );

                if (existing) {
                    return existing;
                }
            }

            throw error;
        }
    }

    async findOneByJournalId(journalId: number, contentHash?: string): Promise<EntryAnalysis | null> {
        const data: Record<string, string | number> = { journalId };
        if (contentHash) {
            data.contentHash = contentHash;
        }

        return this._prisma.entryAnalysis.findFirst({
            where: data,
            orderBy: {
                createdAt: 'desc',
            },
        });
    }

    async findMatchingTagsByUserId(userId: number, tags: string[]): Promise<EntryAnalysis[]> {
        const uniqueTags = [...new Set(tags.filter(Boolean))];
        if (!uniqueTags.length) return [];

        // Consider a bounded recent candidate set, then prefer greater tag overlap.
        const candidates = await this._prisma.entryAnalysis.findMany({
            where: {
                journal: {
                    userId,
                    isDeleted: false
                },
                OR: [
                    { themes: { hasSome: uniqueTags } },
                    { emotionalTone: { hasSome: uniqueTags } },
                    { journal: { tags: { hasSome: uniqueTags } } },
                    { journal: { mood: { in: uniqueTags } } },
                ]
            },
            distinct: ['journalId'],
            orderBy: [{ journal: { createdAt: 'desc' } }, { createdAt: 'desc' }, { id: 'desc' }],
            take: 50,
            include: { journal: { select: { createdAt: true, tags: true, mood: true } } },
        });

        const score = (entry: typeof candidates[number]) => {
            const labels = new Set([...entry.themes, ...entry.emotionalTone, ...entry.journal.tags, entry.journal.mood]);
            return uniqueTags.filter(tag => labels.has(tag)).length;
        };
        // Keep only one analysis for each journal and preserve recency for equal scores.
        const byJournal = new Map<number, typeof candidates[number]>();
        for (const entry of candidates) {
            if (!byJournal.has(entry.journalId)) byJournal.set(entry.journalId, entry);
        }
        return [...byJournal.values()]
            .sort((left, right) => score(right) - score(left))
            .slice(0, 5);
    }
}
