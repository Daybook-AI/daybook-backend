export type LogLevel = 'info' | 'warn' | 'error' | 'debug' | 'verbose' | 'fatal';

export interface LogRecord {
    timestamp: string;
    level: LogLevel;
    service: string;
    environment: string;
    context?: string;
    message: string;
    http?: { method?: string; route?: string; status?: number; durationMs?: number };
}

export function logReason(record: Pick<LogRecord, 'message' | 'http'>): string {
    const message = typeof record.message === 'string' ? record.message : '';
    if ((record.http?.status ?? 0) >= 500) return 'http_server_error';
    if (/quota|free_tier_daily|HTTP 402/i.test(message)) return 'quota_or_credit';
    if (/rate.limit|HTTP 429/i.test(message)) return 'rate_limited';
    if (/timeout|timed out/i.test(message)) return 'timeout';
    if (/connection|unavailable/i.test(message)) return 'dependency_unavailable';
    return 'log_event';
}
