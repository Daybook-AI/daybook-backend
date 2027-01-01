import { Module } from '@nestjs/common';
import { AIModule } from 'src/infra/ai/ai.module';
import { MonitoringController } from './monitoring.controller';
import { MonitoringService } from './monitoring.service';
import { MonitoringTokenGuard } from './monitoring-token.guard';
import { MonitoringTelemetryModule } from './monitoring-telemetry.module';

@Module({
    imports: [AIModule, MonitoringTelemetryModule],
    controllers: [MonitoringController],
    providers: [MonitoringService, MonitoringTokenGuard],
})
export class MonitoringModule {}
