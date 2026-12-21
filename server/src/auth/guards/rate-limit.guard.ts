import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import {
  RATE_LIMIT_KEY,
  RateLimitOptions,
} from '../decorators/rate-limit.decorator.js';

interface RateLimitEntry {
  count: number;
  expiresAt: number;
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly entries = new Map<string, RateLimitEntry>();
  private requestsSinceCleanup = 0;

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    ) ?? { limit: 60, windowMs: 60_000 };
    const now = Date.now();
    const clientIp = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    const key = `${clientIp}:${request.method}:${request.route?.path ?? request.path}`;
    let entry = this.entries.get(key);

    if (!entry || entry.expiresAt <= now) {
      entry = { count: 0, expiresAt: now + options.windowMs };
      this.entries.set(key, entry);
    }

    entry.count += 1;
    this.requestsSinceCleanup += 1;

    if (this.requestsSinceCleanup >= 128) {
      for (const [entryKey, value] of this.entries) {
        if (value.expiresAt <= now) {
          this.entries.delete(entryKey);
        }
      }
      this.requestsSinceCleanup = 0;
    }

    const remaining = Math.max(0, options.limit - entry.count);
    response.setHeader('RateLimit-Limit', options.limit);
    response.setHeader('RateLimit-Remaining', remaining);
    response.setHeader('RateLimit-Reset', Math.ceil(entry.expiresAt / 1000));

    if (entry.count > options.limit) {
      const retryAfter = Math.max(1, Math.ceil((entry.expiresAt - now) / 1000));
      response.setHeader('Retry-After', retryAfter);
      throw new HttpException(
        'Too many requests. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
