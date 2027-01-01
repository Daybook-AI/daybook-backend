import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { RequestLoggerInterceptor } from 'src/core/interceptors/request-logger.interface';
import { StructuredLogger } from 'src/core/logging/structured-logger';
import { csrfOriginMiddleware, parseAllowedOrigins } from 'src/core/security/csrf-origin.middleware';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: new StructuredLogger() });
  const origins = parseAllowedOrigins(process.env.FRONTEND_ORIGINS ?? '');

  app.enableCors({
    origin: origins,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
    exposedHeaders: ['Retry-After'],
  });

  app.use(cookieParser());
  app.use(csrfOriginMiddleware(origins));

  app.setGlobalPrefix('api');

  app.useGlobalInterceptors(
    new RequestLoggerInterceptor()
  );

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) => {
        const message = errors
          .flatMap((error) => Object.values(error.constraints ?? {}))
          .at(0);

        return new BadRequestException({
          message,
          error: 'Bad Request',
          statusCode: 400,
        });
      },
    })
  );

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
