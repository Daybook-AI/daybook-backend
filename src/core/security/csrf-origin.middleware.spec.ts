import { csrfOriginMiddleware, parseAllowedOrigins } from './csrf-origin.middleware';

describe('CSRF origin validation', () => {
    const allowed = ['https://app.example.com'];
    const invoke = (method: string, headers: Record<string, string | undefined>) => {
        const request = { method, get: (name: string) => headers[name] };
        const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
        const next = jest.fn();
        csrfOriginMiddleware(allowed)(request as any, response as any, next);
        return { response, next };
    };

    it('accepts safe methods and trusted origins', () => {
        expect(invoke('GET', {}).next).toHaveBeenCalled();
        expect(invoke('POST', { origin: allowed[0] }).next).toHaveBeenCalled();
        expect(invoke('PATCH', { referer: allowed[0] + '/journal' }).next).toHaveBeenCalled();
    });

    it('rejects missing, opaque and untrusted origins', () => {
        for (const headers of [{}, { origin: 'null' }, { origin: 'https://evil.example' },
            { origin: 'https://app.example.com.evil.example', referer: allowed[0] }]) {
            const { response, next } = invoke('POST', headers);
            expect(response.status).toHaveBeenCalledWith(403);
            expect(next).not.toHaveBeenCalled();
        }
    });

    it('requires exact configured origins', () => {
        expect(parseAllowedOrigins('https://app.example.com/')).toEqual(allowed);
        expect(() => parseAllowedOrigins('*')).toThrow();
        expect(() => parseAllowedOrigins('https://app.example.com/path')).toThrow();
    });
});
