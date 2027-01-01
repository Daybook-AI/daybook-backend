import { RequestHandler } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function parseAllowedOrigins(value: string): string[] {
    const origins = value.split(',').map(origin => origin.trim()).filter(Boolean);
    if (!origins.length) throw new Error('Set FRONTEND_ORIGINS to the allowed frontend origin(s)');

    return [...new Set(origins.map(origin => {
        const url = new URL(origin);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
            url.pathname !== '/' || url.search || url.hash || origin.includes('*')) {
            throw new Error('FRONTEND_ORIGINS must contain exact HTTP(S) origins');
        }
        return url.origin;
    }))];
}

// Browser requests with state-changing methods must come from an allowed origin.
export function csrfOriginMiddleware(origins: string[]): RequestHandler {
    const allowed = new Set(origins);
    return (request, response, next) => {
        if (SAFE_METHODS.has(request.method)) return next();

        const origin = request.get('origin');
        const referer = request.get('referer');
        let source = origin;
        if (!source && referer) {
            try { source = new URL(referer).origin; } catch { /* Reject invalid referers. */ }
        }
        if (!source || !allowed.has(source)) {
            response.status(403).json({ statusCode: 403, message: 'Request origin is not allowed' });
            return;
        }
        next();
    };
}
