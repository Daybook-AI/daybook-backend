import { AppLogger } from 'src/core/logging/app-logger';
import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor } from '@nestjs/common';
import { Request, Response } from 'express';
import { Observable, finalize, tap } from 'rxjs';

@Injectable()
export class RequestLoggerInterceptor implements NestInterceptor {
    private readonly logger = new AppLogger(RequestLoggerInterceptor.name);

    intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
        const http = context.switchToHttp();
        const request = http.getRequest<Request>();
        const response = http.getResponse<Response>();
        const started = Date.now();
        let errorStatus: number | undefined;
        return next.handle().pipe(tap({ error: (error: unknown) => {
            errorStatus = error instanceof HttpException ? error.getStatus() : 500;
            if (errorStatus >= 500) {
                this.logger.error({ http: {
                    method: request.method,
                    route: typeof request.route?.path === 'string' ? request.route.path : 'unmatched',
                    status: errorStatus,
                    durationMs: Date.now() - started,
                } }, 'RequestLoggerInterceptor');
            }
        } }), finalize(() => {
            this.logger.log({
                http: {
                    method: request.method,
                    // Use the route template to avoid logging IDs, query strings or bodies.
                    route: typeof request.route?.path === 'string' ? request.route.path : 'unmatched',
                    status: errorStatus ?? response.statusCode,
                    durationMs: Date.now() - started,
                },
            });
        }));
    }
}
