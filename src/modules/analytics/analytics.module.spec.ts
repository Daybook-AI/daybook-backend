import { INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppConstants } from 'src/core/common/constants';
import { PrismaModule } from 'src/core/config/prisma/prisma.module';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { RedisService } from 'src/core/config/redis/redis.service';
import { AccessTokenGuard } from 'src/core/guards/access-token.guard';
import { JOURNAL_SERVICE } from 'src/core/tokens/service.token';
import { ACCESS_TOKEN_UTILITY } from 'src/core/tokens/utility.token';
import { JournalController } from 'src/modules/journal/controllers/journal.controller';
import { AnalyticsModule } from './analytics.module';

const getJournalById = jest.fn().mockResolvedValue({ data: { id: 42 } });

@Module({
    controllers: [JournalController],
    providers: [
        { provide: JOURNAL_SERVICE, useValue: { getJournalById } },
        { provide: RedisService, useValue: { incrementRateLimit: jest.fn().mockResolvedValue({ count: 1, remainingMs: 60000 }) } },
    ],
})
class JournalRoutingTestModule {}

describe('AnalyticsModule routing', () => {
    let app: INestApplication;
    const findMany = jest.fn().mockResolvedValue([]);
    const verifyAccessToken = jest.fn((token: string) => {
        switch (token) {
            case 'valid-user-7': return { sub: 7, sid: 'session-7' };
            case 'valid-user-12': return { sub: 12, sid: 'session-12' };
            case 'revoked-session': return { sub: 7, sid: 'revoked' };
            case 'mismatched-session': return { sub: 7, sid: 'session-12' };
            default: throw new Error('Invalid access token');
        }
    });
    const sessionLookup = jest.fn(async (key: string) => ({
        'refresh:session-7': '7',
        'refresh:session-12': '12',
    })[key] ?? null);
    const cookie = (token: string) => `${AppConstants.accessTokenName}=${token}`;

    beforeAll(async () => {
        const module = await Test.createTestingModule({
            imports: [PrismaModule, AnalyticsModule, JournalRoutingTestModule],
            providers: [
                { provide: APP_GUARD, useClass: AccessTokenGuard },
                { provide: ACCESS_TOKEN_UTILITY, useValue: { verifyAccessToken } },
                { provide: RedisService, useValue: { get: sessionLookup } },
            ],
        })
            .overrideProvider(PrismaService)
            .useValue({ journal: { findMany } })
            .compile();

        app = module.createNestApplication();
        app.setGlobalPrefix('api');
        app.use(cookieParser());
        await app.init();
    });

    beforeEach(() => jest.clearAllMocks());

    afterAll(async () => {
        await app?.close();
    });

    it('serves journal analytics from its own module without conflicting with journal IDs', async () => {
        const analytics = await request(app.getHttpServer())
            .get('/api/journal/analytics?days=7&timezone=UTC')
            .set('Cookie', cookie('valid-user-7'));
        expect(analytics.status).toBe(200);
        expect(analytics.body.data.dailyActivity).toHaveLength(7);
        expect(findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: expect.objectContaining({ userId: 7, isDeleted: false }) }),
        );
        expect(getJournalById).not.toHaveBeenCalled();

        const journal = await request(app.getHttpServer()).get('/api/journal/42')
            .set('Cookie', cookie('valid-user-7'));
        expect(journal.status).toBe(200);
        expect(getJournalById).toHaveBeenCalledWith(7, '42');
    });

    it.each([undefined, 'invalid-token', 'revoked-session', 'mismatched-session'])(
        'rejects requests without a valid active session (%s)',
        async (token) => {
            const analytics = request(app.getHttpServer()).get('/api/journal/analytics');
            if (token) analytics.set('Cookie', cookie(token));
            const response = await analytics;
            expect(response.status).toBe(401);
            expect(findMany).not.toHaveBeenCalled();
        },
    );

    it('scopes analytics to the authenticated user even when another user ID is supplied', async () => {
        const endpoint = '/api/journal/analytics?days=7&timezone=UTC&userId=99';
        const user7 = await request(app.getHttpServer()).get(endpoint).set('Cookie', cookie('valid-user-7'));
        const user12 = await request(app.getHttpServer()).get(endpoint).set('Cookie', cookie('valid-user-12'));
        expect(user7.status).toBe(200);
        expect(user12.status).toBe(200);
        expect(findMany.mock.calls.map(([query]) => query.where.userId)).toEqual([7, 12]);
    });
});
