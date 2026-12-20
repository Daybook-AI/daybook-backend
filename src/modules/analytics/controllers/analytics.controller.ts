import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from 'src/core/decorators/current-user.decorator';
import { ResponseStatus } from 'src/core/enums/response-status.enum';
import { JournalAnalyticsService } from '../services/journal-analytics.service';

@Controller('journal/analytics')
export class AnalyticsController {
    constructor(private readonly analyticsService: JournalAnalyticsService) {}

    @Get()
    async getAnalytics(
        @CurrentUser('sub') userId: number,
        @Query('days') days = '30',
        @Query('timezone') timezone = 'UTC',
    ) {
        return {
            status: ResponseStatus.Success,
            message: 'Journal analytics fetched',
            data: await this.analyticsService.getAnalytics(Number(userId), Number(days), timezone),
        };
    }
}
