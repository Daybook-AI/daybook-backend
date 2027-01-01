import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

@Injectable()
export class MonitoringTokenGuard implements CanActivate {
    constructor(private readonly config: ConfigService) {}

    canActivate(context: ExecutionContext): boolean {
        const expected = this.config.get<string>('MONITORING_API_TOKEN');
        const request = context.switchToHttp().getRequest<Request>();
        const supplied = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? '')?.[1];
        if (!expected || expected.length < 32 || !supplied) throw new UnauthorizedException();
        const hash = (value: string) => createHash('sha256').update(value).digest();
        if (!timingSafeEqual(hash(expected), hash(supplied))) throw new UnauthorizedException();
        return true;
    }
}
