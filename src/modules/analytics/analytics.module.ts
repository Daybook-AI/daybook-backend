import { Module } from '@nestjs/common';
import { AnalyticsController } from './controllers/analytics.controller';
import { JournalAnalyticsService } from './services/journal-analytics.service';

@Module({
    controllers: [AnalyticsController],
    providers: [JournalAnalyticsService],
})
export class AnalyticsModule {}
