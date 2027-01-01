import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from 'src/modules/auth/auth.module';
import { PrismaModule } from 'src/core/config/prisma/prisma.module';
import { ConfigModule } from '@nestjs/config';
import { RedisModule } from 'src/core/config/redis/redis.module';
import { JournalModule } from 'src/modules/journal/journal.module';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
// import { LoggerModule } from 'nestjs-pino';
// import { Request } from 'express';
import { EntryAnalysisModule } from 'src/modules/entry-analysis/entry-analysis.module';
import { ChatModule } from 'src/modules/chat/chat.module';
import { HealthController } from 'src/health/db-connect';
import { InsightsModule } from 'src/modules/insights/insights.module';
import { AnalyticsModule } from 'src/modules/analytics/analytics.module';
import { AIModule } from './infra/ai/ai.module';
import { MonitoringModule } from './monitoring/monitoring.module';

@Module({
  imports: [
    // LoggerModule.forRoot({
    //   pinoHttp: {
    //     level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',

    //     customProps: (req) => {
    //       const request = req as Request;

    //       if (process.env.NODE_ENV === 'production') {
    //         return {};
    //       }

    //       return {
    //         reqBody: request.body,
    //       };
    //     },

    //     serializers: {
    //       req: (req) => ({
    //         method: req.method,
    //         url: req.url,
    //       }),
    //       res: (res) => ({
    //         statusCode: res.statusCode,
    //       }),
    //     },
    //   },
    // }),

    ConfigModule.forRoot({
      isGlobal: true,
    }),

    ThrottlerModule.forRoot({
      throttlers: [
        {
          ttl: 60_000,
          limit: 100,
        },
      ],
    }),

    PrismaModule,
    RedisModule,
    AIModule,
    MonitoringModule,

    AuthModule,

    // Register the static /journal/analytics route before /journal/:id.
    AnalyticsModule,
    JournalModule,

    EntryAnalysisModule,

    ChatModule,

    InsightsModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    AppService,
  ],
})
export class AppModule {}
