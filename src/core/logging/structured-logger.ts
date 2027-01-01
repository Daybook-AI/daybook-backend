import { LoggerService } from '@nestjs/common';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

type Level = 'info' | 'warn' | 'error' | 'debug' | 'verbose' | 'fatal';

// Avoid serializing arbitrary objects, request bodies, error stacks and provider responses.
export class StructuredLogger implements LoggerService {
    private readonly directory = resolve(process.env.LOG_DIRECTORY ?? 'logs');
    private readonly filesEnabled = process.env.LOG_FILES_ENABLED !== 'false';
    private readonly debugEnabled = process.env.LOG_DEBUG_ENABLED === 'true';

    log(message: unknown, ...params: unknown[]) { this.write('info', message, params); }
    warn(message: unknown, ...params: unknown[]) { this.write('warn', message, params); }
    error(message: unknown, ...params: unknown[]) { this.write('error', message, params); }
    debug(message: unknown, ...params: unknown[]) { if (this.debugEnabled) this.write('debug', message, params); }
    verbose(message: unknown, ...params: unknown[]) { if (this.debugEnabled) this.write('verbose', message, params); }
    fatal(message: unknown, ...params: unknown[]) { this.write('fatal', message, params); }

    private write(level: Level, message: unknown, params: unknown[]) {
        const timestamp = new Date().toISOString();
        const context = typeof params.at(-1) === 'string' && /^[a-zA-Z0-9_.:-]{1,100}$/.test(params.at(-1) as string)
            ? params.at(-1) : undefined;
        // Only explicit structured HTTP metadata is accepted as an object.
        const http = message && typeof message === 'object' && 'http' in message
            ? (message as { http: Record<string, unknown> }).http : undefined;
        const safeHttp = http ? {
            method: typeof http.method === 'string' && /^[A-Z]{1,12}$/.test(http.method) ? http.method : undefined,
            route: typeof http.route === 'string' ? http.route.slice(0, 200) : undefined,
            status: typeof http.status === 'number' ? http.status : undefined,
            durationMs: typeof http.durationMs === 'number' ? http.durationMs : undefined,
        } : undefined;
        const msg = typeof message === 'string' ? redact(message) : message instanceof Error ? message.name : 'Application event';
        const line = JSON.stringify({ timestamp, level, service: 'daybook-backend', environment: process.env.NODE_ENV ?? 'development', context, message: safeHttp ? 'HTTP request' : msg, http: safeHttp }) + '\n';
        (level === 'error' || level === 'fatal' ? process.stderr : process.stdout).write(line);
        if (!this.filesEnabled) return;
        try {
            mkdirSync(this.directory, { recursive: true, mode: 0o700 });
            const day = timestamp.slice(0, 10);
            appendFileSync(join(this.directory, `application-${day}.log`), line, { mode: 0o600 });
            if (level === 'error' || level === 'fatal') {
                appendFileSync(join(this.directory, `error-${day}.log`), line, { mode: 0o600 });
            }
        } catch {
            // Never recurse into the logger if the disk is unavailable.
            process.stderr.write('{"level":"error","message":"Local log file write failed"}\n');
        }
    }
}

export function redact(value: string): string {
    return value
        .replace(/(bearer\s+)[^\s,;"']+/gi, '$1[REDACTED]')
        .replace(/((?:password|passwd|token|secret|api[_-]?key|authorization|cookie)\s*["']?\s*[:=]\s*["']?)[^\s,;"'}]+/gi, '$1[REDACTED]')
        .replace(/(postgres(?:ql)?:\/\/)[^\s@]+@/gi, '$1[REDACTED]@')
        .replace(/[\r\n]/g, ' ')
        .slice(0, 2000);
}
