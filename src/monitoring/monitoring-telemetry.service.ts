import { Injectable } from '@nestjs/common';

type Feature = 'chat' | 'insight' | 'journal';
export interface Observation {
    successes: number;
    failures: number;
    lastResult: 'success' | 'failure';
    lastObservedAt: string;
}

@Injectable()
export class MonitoringTelemetry {
    private readonly observations = new Map<Feature, Observation>();

    record(operation: string | undefined, success: boolean) {
        if (!['chat.reply', 'insight.generate', 'journal.analysis'].includes(operation ?? '')) return;
        const prefix = operation?.split('.')[0];
        if (prefix !== 'chat' && prefix !== 'insight' && prefix !== 'journal') return;
        const previous = this.observations.get(prefix);
        this.observations.set(prefix, {
            successes: (previous?.successes ?? 0) + Number(success),
            failures: (previous?.failures ?? 0) + Number(!success),
            lastResult: success ? 'success' : 'failure',
            lastObservedAt: new Date().toISOString(),
        });
    }

    snapshot() {
        return Object.fromEntries((['chat', 'insight', 'journal'] as const).map(feature => {
            const observation = this.observations.get(feature);
            const recent = observation && Date.now() - Date.parse(observation.lastObservedAt) < 15 * 60_000;
            return [feature, {
                status: recent ? observation.lastResult === 'success' ? 'up' : 'degraded' : 'unknown',
                observation: observation ?? null,
            }];
        }));
    }
}
