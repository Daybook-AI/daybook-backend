export interface IInsightGenerationService {
    processReservedRun(
        runId: number,
        userId: number,
        successfulCheckpoint: number,
    ): Promise<void>;
}
