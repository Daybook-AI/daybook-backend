import { BadRequestException, Controller, Get, Header, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from 'src/core/decorators/public.decorator';
import { MonitoringTokenGuard } from './monitoring-token.guard';
import { MonitoringService } from './monitoring.service';

// This guard uses a dedicated machine credential. Ordinary user sessions cannot access monitoring.
@Public()
@UseGuards(MonitoringTokenGuard)
@Controller('monitoring')
export class MonitoringController {
    constructor(private readonly monitoring: MonitoringService) {}

    @Get('health')
    @Header('Cache-Control', 'no-store')
    async health(@Res({ passthrough: true }) response: Response) {
        const result = await this.monitoring.health();
        if (result.status === 'unhealthy') response.status(503);
        return result;
    }

    @Get('events')
    @Header('Cache-Control', 'no-store')
    events(@Query('limit') rawLimit?: string, @Query('level') level?: string) {
        const limit = rawLimit === undefined ? 50 : Number(rawLimit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 200 ||
            (level !== undefined && !['warn', 'error', 'fatal'].includes(level))) {
            throw new BadRequestException('Invalid limit or level');
        }
        return this.monitoring.events(limit, level);
    }

    @Get('alerts')
    @Header('Cache-Control', 'no-store')
    alerts() { return this.monitoring.alerts(); }
}
