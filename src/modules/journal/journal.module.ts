import { Module } from '@nestjs/common';
import { JournalController } from 'src/modules/journal/controllers/journal.controller';
import { JournalService } from './services/implementations/journal.service';
import { JOURNAL_SERVICE } from 'src/core/tokens/service.token';
import { JournalRepository } from 'src/core/repositories/implementation/journal.repository';
import { JOURNAL_REPOSITORY } from 'src/core/tokens/repository.token';
import { UserMemoryService } from 'src/infra/user-memory-profile/user-memory.service';
import { AIModule } from 'src/infra/ai/ai.module';
import { UserMemoryProfileModule } from 'src/infra/user-memory-profile/user-memory-profile.module';
import { InsightAggregationModule } from 'src/infra/insight-aggregation/insight-aggregation.module';

@Module({
    imports: [AIModule, UserMemoryProfileModule, InsightAggregationModule],
    controllers: [JournalController],
    providers: [
        JournalService,
        JournalRepository,

        {
            provide: JOURNAL_SERVICE,
            useExisting: JournalService
        },
        {
            provide: JOURNAL_REPOSITORY,
            useExisting: JournalRepository
        },
    ],
    exports: [JOURNAL_REPOSITORY]
})
export class JournalModule { }
