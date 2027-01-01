import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './db-connect';

jest.mock('src/infra/ai/providers/openrouter-ai.service', () => ({ OpenRouterAIService: class {} }));
jest.mock('src/core/config/prisma/prisma.service', () => ({ PrismaService: class {} }));

describe('public database health', () => {
    it('does not expose database error details', async () => {
        const prisma = { $queryRaw: jest.fn().mockRejectedValue(new Error('private connection details')) };
        const controller = new HealthController(prisma as any, {} as any);
        const result = controller.checkDatabase();
        await expect(result).rejects.toBeInstanceOf(ServiceUnavailableException);
        await expect(result).rejects.toThrow('Database unavailable');
    });
});
