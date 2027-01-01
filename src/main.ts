import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { RequestLoggerInterceptor } from 'src/core/interceptors/request-logger.interface';
import { StructuredLogger } from 'src/core/logging/structured-logger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: new StructuredLogger() });
  const origins = (process.env.FRONTEND_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0) {
    throw new Error('Set FRONTEND_ORIGINS to the allowed frontend origin(s)');
  }

  app.enableCors({
    origin: origins,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  });

  app.use(cookieParser());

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
