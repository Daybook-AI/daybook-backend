import { AuthService } from './auth.service.ts.service';
import { createHash } from 'node:crypto';

jest.mock('@nestjs/config', () => ({ ConfigService: class ConfigService {} }));

describe('Account recovery and deletion', () => {
    const user = { id: 12, email: 'test@example.com', password: 'old-hash', isActive: true };
    const makeService = () => {
        const keys = new Map<string, string>();
        const redis = {
            set: jest.fn(async (key: string, value: string) => { keys.set(key, value); }),
            get: jest.fn(async (key: string) => keys.get(key) ?? null),
            del: jest.fn(async (key: string) => Number(keys.delete(key))),
        };
        const config = { getOrThrow: jest.fn(() => 'http://localhost:4200') };
        const users = {
            findByEmail: jest.fn(async () => user),
            findById: jest.fn(async () => user),
            updatePasswordById: jest.fn(async () => user),
            deleteById: jest.fn(async () => undefined),
        };
        const hash = { verify: jest.fn(async () => false), hash: jest.fn(async () => 'new-hash') };
        const email = { sendPasswordResetEmail: jest.fn(async (_email: string, _url: string) => undefined) };
        const service = new AuthService(redis as never, config as never, users as never, hash as never,
            {} as never, {} as never, email as never, {} as never);
        return { service, users, hash, email, keys };
    };

    it('sends the raw token, stores its hash, and accepts it only once', async () => {
        const { service, email, keys, users } = makeService();
        await service.generatePasswordResetToken(user.email);
        const url = new URL(email.sendPasswordResetEmail.mock.calls[0][1]);
        const token = url.searchParams.get('token')!;
        const digest = createHash('sha256').update(token).digest('hex');
        expect(keys.has('forgotPassword:' + digest)).toBe(true);
        await expect(service.changePassword('NewPass1!', token)).resolves.toBe(true);
        await expect(service.changePassword('NewPass1!', token)).rejects.toThrow();
        expect(users.updatePasswordById).toHaveBeenCalledTimes(1);
    });

    it('requires the current password to delete an account', async () => {
        const { service, users, hash } = makeService();
        await expect(service.deleteAccount(user.id, 'wrong')).rejects.toThrow();
        expect(users.deleteById).not.toHaveBeenCalled();
        hash.verify.mockResolvedValue(true);
        await service.deleteAccount(user.id, 'correct');
        expect(users.deleteById).toHaveBeenCalledWith(user.id);
    });
});
