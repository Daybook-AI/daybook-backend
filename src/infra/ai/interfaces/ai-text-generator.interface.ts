import type { IAICompletionRequest, IAICompletionResult, IAIStreamChunk, IAIStreamRequest } from './ai-completion.types';

export interface IAITextGenerator {
    generate(request: IAICompletionRequest): Promise<IAICompletionResult>;
    generateStream?(
        request: IAIStreamRequest,
        signal?: AbortSignal,
    ): AsyncGenerator<IAIStreamChunk>;
}