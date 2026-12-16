import { Module } from '@nestjs/common';
import { AIModule } from 'src/infra/ai/ai.module';
import { InsightContextService } from './insight-context.service';
import { InsightDecisionProcessor } from './insight-decision-processor';
import { InsightGenerationService } from './insight-generation.service';
import { InsightResponseValidator } from './insight-response-validator';
import { InsightLifecycleService } from './insight-lifecycle.service';
import { INSIGHT_GENERATION_SERVICE } from './tokens';

@Module({
    imports: [AIModule],
    providers: [
        InsightContextService,
        InsightLifecycleService,
        InsightResponseValidator,
        InsightDecisionProcessor,
        InsightGenerationService,
        {
            provide: INSIGHT_GENERATION_SERVICE,
            useExisting: InsightGenerationService,
        },
    ],
    exports: [INSIGHT_GENERATION_SERVICE],
})
export class InsightGenerationModule {}
