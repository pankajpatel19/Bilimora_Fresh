import { ForbiddenException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { AuthCookieService } from '../auth-cookie.service.js';
import { CsrfGuard } from './csrf.guard.js';

describe('CsrfGuard', () => {
  const cookieService = {
    csrfCookieName: 'csrf_token',
  } as AuthCookieService;
  const config = {
    getOrThrow: () => 'http://localhost:5173',
  };
  const guard = new CsrfGuard(config as never, cookieService);

  function context(request: Record<string, unknown>) {
    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as never;
  }

  it('allows safe read-only methods without a CSRF token', () => {
    expect(guard.canActivate(context({ method: 'GET', headers: {} }))).toBe(
      true,
    );
  });

  it('requires an allowed Origin and matching CSRF cookie/header for writes', () => {
    const token = randomBytes(32).toString('base64url');
    expect(
      guard.canActivate(
        context({
          method: 'POST',
          headers: { origin: 'http://localhost:5173', 'x-csrf-token': token },
          cookies: { csrf_token: token },
        }),
      ),
    ).toBe(true);
  });

  it('rejects missing and mismatched CSRF tokens and untrusted Origins', () => {
    const token = randomBytes(32).toString('base64url');
    const baseRequest = {
      method: 'POST',
      headers: { origin: 'http://localhost:5173', 'x-csrf-token': token },
      cookies: { csrf_token: token },
    };

    expect(() =>
      guard.canActivate(
        context({
          ...baseRequest,
          headers: { ...baseRequest.headers, 'x-csrf-token': 'wrong' },
        }),
      ),
    ).toThrow(ForbiddenException);
    expect(() =>
      guard.canActivate(
        context({
          ...baseRequest,
          headers: {
            ...baseRequest.headers,
            origin: 'https://attacker.example',
          },
        }),
      ),
    ).toThrow(ForbiddenException);
    expect(() =>
      guard.canActivate(
        context({
          method: 'POST',
          headers: { origin: 'http://localhost:5173' },
          cookies: {},
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});
