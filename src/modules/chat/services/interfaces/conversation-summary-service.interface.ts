export interface IConversationSummaryService {
    updateSummary(conversationId: number): Promise<void>;
}