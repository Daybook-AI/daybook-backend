import { Module } from '@nestjs/common';
import { UserInsightContextRepository } from 'src/core/repositories/implementation/user-insight-context.repository';
import { USER_INSIGHT_CONTEXT_REPOSITORY } from 'src/core/tokens/repository.token';
import { InsightAggregationService } from './insight-aggregation.service';
import { INSIGHT_AGGREGATION_SERVICE } from './tokens';

@Module({
    providers: [
        UserInsightContextRepository,
        InsightAggregationService,
        {
            provide: USER_INSIGHT_CONTEXT_REPOSITORY,
            useExisting: UserInsightContextRepository,
        },
        {
            provide: INSIGHT_AGGREGATION_SERVICE,
            useExisting: InsightAggregationService,
        },
    ],
    exports: [INSIGHT_AGGREGATION_SERVICE],
})
export class InsightAggregationModule {}
