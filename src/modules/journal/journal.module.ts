import { Module } from '@nestjs/common';
import { JournalController } from 'src/modules/journal/controllers/journal.controller';
import { JournalService } from './services/implementations/journal.service';
import { JOURNAL_SERVICE, USER_MEMORY_SERVICE } from 'src/core/tokens/service.token';
import { JournalRepository } from 'src/core/repositories/implementation/journal.repository';
import { JOURNAL_REPOSITORY, USER_MEMORY_PROFILE_REPOSITORY } from 'src/core/tokens/repository.token';
import { UserMemoryService } from 'src/infra/implementation/user-memory.service';
import { AIModule } from 'src/infra/ai/ai.module';
import { UserMemoryProfileRepository } from 'src/core/repositories/implementation/user-memory.repository';

@Module({
    imports: [AIModule],
    controllers: [JournalController],
    providers: [
        JournalService,
        JournalRepository,
        UserMemoryService,
        UserMemoryProfileRepository,

        {
            provide: JOURNAL_SERVICE,
            useExisting: JournalService
        },
        {
            provide: JOURNAL_REPOSITORY,
            useExisting: JournalRepository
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
    exports: [JOURNAL_REPOSITORY]
})
export class JournalModule { }
