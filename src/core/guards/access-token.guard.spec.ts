import { UnauthorizedException } from '@nestjs/common';
import { AccessTokenGuard } from './access-token.guard';
import { AppConstants } from 'src/core/common/constants';

describe('AccessTokenGuard account isolation', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
    const tokens = { verifyAccessToken: jest.fn() };
    const redis = { get: jest.fn() };
    const guard = new AccessTokenGuard(reflector as any, tokens as any, redis as any);
    const request = () => ({
        cookies: { [AppConstants.accessTokenName]: 'signed-token' },
        body: { userId: 99 },
    });
    const context = (req: unknown) => ({
        getHandler: () => 'handler',
        getClass: () => 'controller',
        switchToHttp: () => ({ getRequest: () => req }),
    });

    beforeEach(() => jest.clearAllMocks());

    it('uses the verified token identity and checks the session', async () => {
        const req = request();
        tokens.verifyAccessToken.mockReturnValue({ sub: 7, sid: 'session-7' });
        redis.get.mockResolvedValue('7');
        await expect(guard.canActivate(context(req) as any)).resolves.toBe(true);
        expect((req as any).user.sub).toBe(7);
        expect(redis.get).toHaveBeenCalledWith('refresh:session-7');
    });

    it('rejects a token whose session belongs to another account', async () => {
        tokens.verifyAccessToken.mockReturnValue({ sub: 7, sid: 'session-12' });
        redis.get.mockResolvedValue('12');
        await expect(guard.canActivate(context(request()) as any)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('rejects invalid tokens before looking up a session', async () => {
        tokens.verifyAccessToken.mockImplementation(() => { throw new Error('invalid'); });
        await expect(guard.canActivate(context(request()) as any)).rejects.toBeInstanceOf(UnauthorizedException);
        expect(redis.get).not.toHaveBeenCalled();
    });
});
