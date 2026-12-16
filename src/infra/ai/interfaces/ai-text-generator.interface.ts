import type { IAICompletionRequest, IAICompletionResult, IAIStreamChunk } from './ai-completion.types';

export interface IAITextGenerator {
    generate(request: IAICompletionRequest): Promise<IAICompletionResult>;
    generateStream?(
        request: IAICompletionRequest,
        signal?: AbortSignal,
    ): AsyncGenerator<IAIStreamChunk>;
}