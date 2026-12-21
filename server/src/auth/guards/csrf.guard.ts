import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { AuthCookieService } from '../auth-cookie.service.js';

interface CsrfRequest extends Request {
  cookies: Record<string, string>;
}

@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowedOrigins: Set<string>;

  constructor(
    config: ConfigService,
    private readonly cookies: AuthCookieService,
  ) {
    this.allowedOrigins = new Set(
      config
        .getOrThrow<string>('CORS_ORIGINS')
        .split(',')
        .map((origin) => origin.trim()),
    );
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<CsrfRequest>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      return true;
    }

    const origin = request.headers.origin;
    const csrfCookie = request.cookies?.[this.cookies.csrfCookieName];
    const csrfHeader = request.headers['x-csrf-token'];

    if (
      !origin ||
      !this.allowedOrigins.has(origin) ||
      typeof csrfCookie !== 'string' ||
      typeof csrfHeader !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(csrfCookie) ||
      !/^[A-Za-z0-9_-]{43}$/.test(csrfHeader)
    ) {
      throw new ForbiddenException('CSRF validation failed.');
    }

    const cookieBuffer = Buffer.from(csrfCookie);
    const headerBuffer = Buffer.from(csrfHeader);
    if (
      cookieBuffer.length !== headerBuffer.length ||
      !timingSafeEqual(cookieBuffer, headerBuffer)
    ) {
      throw new ForbiddenException('CSRF validation failed.');
    }

    return true;
  }
}
