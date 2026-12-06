import { Module } from "@nestjs/common";
import { UserMemoryProfileRepository } from "src/core/repositories/implementation/user-memory.repository";
import { USER_MEMORY_PROFILE_REPOSITORY } from "src/core/tokens/repository.token";
import { OpenRouterAIService } from "src/infra/ai/providers/openrouter-ai.service";
import { AI_TEXT_GENERATOR } from "src/infra/ai/tokens/ai.tokens";
import { USER_MEMORY_SERVICE } from "src/infra/user-memory-profile/tokens";
import { UserMemoryService } from "src/infra/user-memory-profile/user-memory.service";

@Module({
    providers: [
        UserMemoryService,
        OpenRouterAIService,
        UserMemoryProfileRepository,

        {
            provide: AI_TEXT_GENERATOR,
            useExisting: OpenRouterAIService
        },
        {
            provide: USER_MEMORY_SERVICE,
            useExisting: UserMemoryService
        },
        {
            provide: USER_MEMORY_PROFILE_REPOSITORY,
            useExisting: UserMemoryProfileRepository
        },
    ],
    exports: [USER_MEMORY_SERVICE, USER_MEMORY_PROFILE_REPOSITORY]
})
export class UserMemoryProfileModule { }