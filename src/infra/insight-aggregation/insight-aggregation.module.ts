import { Module } from "@nestjs/common";
import { UserInsightContextRepository } from "src/core/repositories/implementation/user-insight-context.repository";
import { USER_INSIGHT_CONTEXT_REPOSITORY } from "src/core/tokens/repository.token";
import { InsightAggregationService } from "src/infra/insight-aggregation/insight-aggregation.service";
import { INSIGHT_AGGREGATION_SERVICE } from "src/infra/insight-aggregation/tokens";

@Module({
    imports: [],
    providers: [
        UserInsightContextRepository,
        InsightAggregationService,

        {
            provide: USER_INSIGHT_CONTEXT_REPOSITORY,
            useExisting: UserInsightContextRepository
        },
        {
            provide: INSIGHT_AGGREGATION_SERVICE,
            useExisting: InsightAggregationService
        },
    ],
    exports: [INSIGHT_AGGREGATION_SERVICE]
})
export class InsightAggregationModule { }