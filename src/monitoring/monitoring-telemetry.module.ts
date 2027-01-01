import { Global, Module } from '@nestjs/common';
import { MonitoringTelemetry } from './monitoring-telemetry.service';

@Global()
@Module({ providers: [MonitoringTelemetry], exports: [MonitoringTelemetry] })
export class MonitoringTelemetryModule {}
