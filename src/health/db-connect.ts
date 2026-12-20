import { Controller, Get, Header } from '@nestjs/common';
import { PrismaService } from 'src/core/config/prisma/prisma.service';
import { Public } from 'src/core/decorators/public.decorator';
import { ResponseStatus } from 'src/core/enums/response-status.enum';
import { OpenRouterAIService } from 'src/infra/ai/providers/openrouter-ai.service';

@Public()
@Controller('health')
export class HealthController {
    constructor(
        private readonly prisma: PrismaService,
        private readonly ai: OpenRouterAIService,
    ) { }

    @Get('ai')
    @Header('Cache-Control', 'no-store')
    async checkAI() {
        return { available: await this.ai.isAvailable() };
    }

    @Get('db')
    async checkDatabase() {
        try {
            // Run a lightweight raw query or count check
            await this.prisma.$queryRaw`SELECT 1`;
            return { status: ResponseStatus.Success, message: 'Successfully connected to PostgreSQL!' };
        } catch (error: any) {
            return { status: ResponseStatus.Error, message: 'Failed to connect to database', error: error.message };
        }
    }
}
