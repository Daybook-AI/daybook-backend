import { Module } from '@nestjs/common';
import { INSIGHT_QUERY_SERVICE } from 'src/core/tokens/service.token';
import { InsightsController } from './controllers/insights.controller';
import { InsightQueryService } from './services/insight-query.service';

@Module({
  controllers: [InsightsController],
  providers: [
    InsightQueryService,
    {
      provide: INSIGHT_QUERY_SERVICE,
      useExisting: InsightQueryService,
    },
  ],
  exports: [INSIGHT_QUERY_SERVICE],
})
export class InsightsModule {}
