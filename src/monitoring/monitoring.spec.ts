import { UnauthorizedException } from '@nestjs/common';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MonitoringTokenGuard } from './monitoring-token.guard';
import { MonitoringService } from './monitoring.service';
import { MonitoringTelemetry } from './monitoring-telemetry.service';

jest.mock('src/core/config/prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('src/infra/ai/providers/openrouter-ai.service', () => ({ OpenRouterAIService: class {} }));
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));

describe('monitoring', () => {
    it('requires a configured private bearer token', () => {
        const token = 'a'.repeat(40);
        const context = (authorization?: string) => ({
            switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }),
        }) as any;
        const guard = new MonitoringTokenGuard({ get: () => token } as any);
        expect(() => guard.canActivate(context())).toThrow(UnauthorizedException);
        expect(() => guard.canActivate(context('Bearer wrong'))).toThrow(UnauthorizedException);
        expect(guard.canActivate(context('Bearer ' + token))).toBe(true);
        expect(() => new MonitoringTokenGuard({ get: () => undefined } as any)
            .canActivate(context('Bearer ' + token))).toThrow(UnauthorizedException);
    });

    it('reports dependency failures and observed feature state', async () => {
        const telemetry = new MonitoringTelemetry();
        telemetry.record('chat.reply', false);
        telemetry.record('chat.tags', true);
        const service = new MonitoringService(
            { $queryRaw: jest.fn().mockResolvedValue(1) } as any,
            { ping: jest.fn().mockRejectedValue(new Error('private')) } as any,
            { isAvailable: jest.fn().mockResolvedValue(false) } as any,
            telemetry, {} as any,
        );
        const result = await service.health();
        expect(result.status).toBe('unhealthy');
        expect(result.checks.redis.status).toBe('down');
        expect(result.features.chat.status).toBe('degraded');
        expect(result.features.insight.status).toBe('unknown');
        expect(JSON.stringify(result)).not.toContain('private');
    });

    it('returns only metadata for warnings and errors, and derives alerts', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'daybook-monitor-test-'));
        try {
            const timestamp = new Date().toISOString();
            await writeFile(join(directory, 'application-2027-01-01.log'), [
                JSON.stringify({ timestamp, level: 'warn', context: 'OpenRouterAIService', message: 'private journal' }),
                JSON.stringify({ timestamp, level: 'error', context: 'Redis', message: 'password=secret' }),
            ].join('\n') + '\n');
            const service = new MonitoringService(
                { $queryRaw: jest.fn().mockResolvedValue(1) } as any,
                { ping: jest.fn().mockResolvedValue('PONG') } as any,
                { isAvailable: jest.fn().mockResolvedValue(true) } as any,
                new MonitoringTelemetry(), { get: (key: string) => key === 'LOG_DIRECTORY' ? directory : undefined } as any,
            );
            const events = await service.events(10);
            expect(events).toHaveLength(2);
            expect(JSON.stringify(events)).not.toMatch(/private journal|password=secret/);
            expect(await service.events(10, 'error')).toHaveLength(1);
            const alerts = await service.alerts();
            expect(alerts.alerts).toEqual(expect.arrayContaining([
                expect.objectContaining({ source: 'redis', severity: 'critical' }),
                expect.objectContaining({ source: 'ai', severity: 'warning' }),
            ]));
        } finally { await rm(directory, { recursive: true, force: true }); }
    });
});
