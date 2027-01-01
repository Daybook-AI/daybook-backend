import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { open, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import Redis from 'ioredis';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { REDIS_CLIENT } from 'src/core/config/redis/redis.constant';
import { OpenRouterAIService } from 'src/infra/ai/providers/openrouter-ai.service';
import { MonitoringTelemetry } from './monitoring-telemetry.service';
import { logReason } from 'src/core/logging/log-record';

type Check = { status: 'up' | 'down'; durationMs: number };
type Event = {
    timestamp: string;
    level: 'warn' | 'error' | 'fatal';
    context?: string;
    category: string;
    reason: string;
    http?: { method?: string; route?: string; status?: number; durationMs?: number };
};

@Injectable()
export class MonitoringService {
    constructor(
        private readonly prisma: PrismaService,
        @Inject(REDIS_CLIENT) private readonly redis: Redis,
        private readonly ai: OpenRouterAIService,
        private readonly telemetry: MonitoringTelemetry,
        private readonly config: ConfigService,
    ) {}

    private async check(probe: () => Promise<unknown>): Promise<Check> {
        const start = Date.now();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                probe().then(value => { if (value === false) throw new Error('Unavailable'); }),
                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Timeout')), 9000); }),
            ]);
            return { status: 'up', durationMs: Date.now() - start };
        } catch {
            return { status: 'down', durationMs: Date.now() - start };
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    async health() {
        const [database, redis, ai] = await Promise.all([
            this.check(() => this.prisma.$queryRaw`SELECT 1`),
            this.check(() => this.redis.ping().then(reply => reply === 'PONG')),
            this.check(() => this.ai.isAvailable()),
        ]);
        const checks = { server: { status: 'up' as const }, database, redis, ai };
        return {
            timestamp: new Date().toISOString(),
            status: database.status === 'down' || redis.status === 'down' ? 'unhealthy'
                : ai.status === 'down' ? 'degraded' : 'healthy',
            checks,
            features: this.telemetry.snapshot(),
            featureObservationScope: 'current process since startup',
        };
    }

    private event(entry: any, level?: string): Event | undefined {
        if (!entry || !['warn', 'error', 'fatal'].includes(entry.level) || (level && entry.level !== level)) return;
        if (typeof entry.timestamp !== 'string' || !Number.isFinite(Date.parse(entry.timestamp))) return;
        const context = typeof entry.context === 'string' && /^[A-Za-z0-9_.:-]{1,100}$/.test(entry.context)
            ? entry.context : undefined;
        const http = entry.http && typeof entry.http === 'object' ? {
            method: typeof entry.http.method === 'string' && /^[A-Z]{1,12}$/.test(entry.http.method) ? entry.http.method : undefined,
            route: typeof entry.http.route === 'string' && /^[/A-Za-z0-9_:. -]{1,200}$/.test(entry.http.route) ? entry.http.route : undefined,
            status: Number.isInteger(entry.http.status) ? entry.http.status : undefined,
            durationMs: Number.isFinite(entry.http.durationMs) ? entry.http.durationMs : undefined,
        } : undefined;
        const category = context?.includes('OpenRouter') ? 'ai'
            : context?.includes('Redis') ? 'redis'
            : context?.includes('Prisma') ? 'database' : 'application';
        const reason = ['http_server_error', 'quota_or_credit', 'rate_limited', 'timeout', 'dependency_unavailable', 'log_event']
            .includes(entry.message) ? entry.message : logReason({ message: entry.message, http });
        return { timestamp: entry.timestamp, level: entry.level, context, http, category, reason };
    }

    // Read a bounded tail of local daily logs. Return metadata only.
    async events(limit: number, level?: string): Promise<Event[]> {
        if (this.config.get<string>('LOG_FILES_ENABLED') === 'false') return [];
        const directory = resolve(this.config.get<string>('LOG_DIRECTORY') ?? 'logs');
        let files: string[];
        try { files = await readdir(directory); } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
            throw error;
        }
        const names = files.filter(name => /^application-\d{4}-\d{2}-\d{2}\.log$/.test(name)).sort().reverse().slice(0, 7);
        const result: Event[] = [];
        for (const name of names) {
            const file = await open(join(directory, name), 'r');
            try {
                const size = (await file.stat()).size;
                const length = Math.min(size, 512 * 1024);
                const buffer = Buffer.alloc(length);
                await file.read(buffer, 0, length, size - length);
                const lines = buffer.toString('utf8').split('\n');
                if (size > length) lines.shift();
                for (const line of lines.reverse()) {
                    try {
                        const event = this.event(JSON.parse(line), level);
                        if (!event) continue;
                        result.push(event);
                        if (result.length >= limit) return result;
                    } catch { /* Ignore incomplete or malformed log lines. */ }
                }
            } finally { await file.close(); }
        }
        return result;
    }

    async alerts() {
        const [health, events] = await Promise.all([this.health(), this.events(100)]);
        const alerts: Array<{ severity: 'critical' | 'warning'; source: string; reason: string }> = [];
        for (const [source, check] of Object.entries(health.checks)) {
            if (check.status === 'down') alerts.push({
                severity: source === 'ai' ? 'warning' : 'critical', source, reason: 'dependency_unavailable',
            });
        }
        const recent = events.filter(event => Date.now() - Date.parse(event.timestamp) < 15 * 60_000 && Date.parse(event.timestamp) <= Date.now());
        for (const category of ['ai', 'redis', 'database', 'application']) {
            const matches = recent.filter(event => event.category === category);
            if (matches.length) alerts.push({
                severity: matches.some(event => event.level !== 'warn') ? 'critical' : 'warning',
                source: category, reason: 'recent_log_events',
            });
        }
        return { timestamp: new Date().toISOString(), windowMinutes: 15, alerts };
    }
}
