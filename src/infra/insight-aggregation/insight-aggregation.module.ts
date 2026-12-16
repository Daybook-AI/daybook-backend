import { Module } from '@nestjs/common';
import { UserInsightContextRepository } from 'src/core/repositories/implementation/user-insight-context.repository';
import { USER_INSIGHT_CONTEXT_REPOSITORY } from 'src/core/tokens/repository.token';
import { InsightAggregationService } from './insight-aggregation.service';
import { INSIGHT_AGGREGATION_SERVICE } from './tokens';
import { InsightMilestoneService } from './insight-milestone.service';
import { INSIGHT_MILESTONE_SERVICE } from './tokens';

@Module({
    providers: [
        UserInsightContextRepository,
        InsightAggregationService,
        InsightMilestoneService,
        {
            provide: USER_INSIGHT_CONTEXT_REPOSITORY,
            useExisting: UserInsightContextRepository,
        },
        {
            provide: INSIGHT_AGGREGATION_SERVICE,
            useExisting: InsightAggregationService,
        },
        {
            provide: INSIGHT_MILESTONE_SERVICE,
            useExisting: InsightMilestoneService,
        },
    ],
    exports: [
        INSIGHT_AGGREGATION_SERVICE,
        INSIGHT_MILESTONE_SERVICE,
    ],
})
export class InsightAggregationModule {}
