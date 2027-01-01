import { setTimeout as wait } from 'node:timers/promises';

export function isTransientAIError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const e = error as { status?: number; name?: string; error?: { metadata?: { limit_source?: string } } };
    const source = e.error?.metadata?.limit_source;
    if (source?.includes('daily') || source?.includes('quota') || e.name === 'AbortError' || e.name === 'APIUserAbortError') return false;
    return e.status === 429 || (typeof e.status === 'number' && e.status >= 500 && e.status <= 599)
        || e.name === 'APIConnectionTimeoutError' || e.name === 'APIConnectionError';
}

export async function withAIRetry<T>(
    action: (signal: AbortSignal) => Promise<T>,
    options: { signal?: AbortSignal; deadlineMs?: number; onRetry?: (delayMs: number) => void; shouldRetry?: (error: unknown) => boolean } = {},
): Promise<T> {
    const deadlineMs = options.deadlineMs ?? 60_000;
    const deadline = Date.now() + deadlineMs;
    const timeout = AbortSignal.timeout(deadlineMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    for (let attempt = 1; ; attempt++) {
        signal.throwIfAborted();
        try { return await action(signal); }
        catch (error) {
            const headers = (error as { headers?: Headers } | null)?.headers;
            const retryAfter = headers?.get?.('retry-after');
            const seconds = retryAfter == null ? undefined : Number(retryAfter);
            const delayMs = retryAfter == null ? 500 + Math.floor(Math.random() * 250)
                : Number.isFinite(seconds) ? Math.max(250, seconds! * 1000) : Date.parse(retryAfter) - Date.now();
            if (attempt >= 2 || signal.aborted || !isTransientAIError(error) || options.shouldRetry?.(error) === false || !Number.isFinite(delayMs)
                || delayMs < 0 || delayMs > 3000 || Date.now() + delayMs >= deadline) throw error;
            options.onRetry?.(delayMs);
            await wait(delayMs, undefined, { signal });
        }
    }
}
