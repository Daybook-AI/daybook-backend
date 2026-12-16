import { Injectable } from "@nestjs/common";
import { EntryAnalysis } from "generated/prisma/client";
import { PrismaService } from "src/core/config/prisma/prisma.service";
import { ICreateEntryAnalysis } from "src/core/interfaces/entry-analysis.interface";
import { IEntryAnalysisReposiotry } from "src/core/repositories/interface/entry-analysis-repo.interface";

@Injectable()
export class EntryAnalysisRepository implements IEntryAnalysisReposiotry {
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
        return this._prisma.entryAnalysis.findMany({
            where: {
                journal: {
                    userId,
                    isDeleted: false
                },
                OR: [
                    { themes: { hasSome: tags } },
                    { emotionalTone: { hasSome: tags } },
                    { journal: { tags: { hasSome: tags } } },
                    { journal: { mood: { in: tags } } },
                ]
            }
        })
    }
}