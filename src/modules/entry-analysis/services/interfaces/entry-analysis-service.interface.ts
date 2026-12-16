import { IResponse } from "src/core/common/interface";
import { IEntryAnalysis } from "src/core/interfaces/entry-analysis.interface";

export interface IEntryAnalysisService {
    generateAnalysis(journalId: number, userId: number): Promise<IResponse<IEntryAnalysis>>;
    getEntryAnalysisByTagsAndUserId(userId: number, tags: string[]): Promise<IEntryAnalysis[]>;
}