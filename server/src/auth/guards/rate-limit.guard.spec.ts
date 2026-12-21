import { HttpException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { RateLimitGuard } from './rate-limit.guard.js';

describe('RateLimitGuard', () => {
  it('limits requests per client and route and emits retry information', () => {
    const reflector = {
      getAllAndOverride: () => ({ limit: 1, windowMs: 60_000 }),
    };
    const guard = new RateLimitGuard(reflector as never);
    const response = { setHeader: jest.fn() };
    const request = {
      ip: '127.0.0.1',
      method: 'POST',
      path: '/auth/login',
      route: { path: '/auth/login' },
      socket: { remoteAddress: '127.0.0.1' },
    };
    const context = {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as never;

    expect(guard.canActivate(context)).toBe(true);
    expect(() => guard.canActivate(context)).toThrow(HttpException);
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Limit', 1);
    expect(response.setHeader).toHaveBeenCalledWith(
      'Retry-After',
      expect.any(Number),
    );
  });
});
