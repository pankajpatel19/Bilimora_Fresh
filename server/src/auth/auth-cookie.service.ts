import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import { randomBytes } from 'node:crypto';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

@Injectable()
export class AuthCookieService {
  private readonly secure: boolean;
  private readonly sameSite: CookieOptions['sameSite'];

  constructor(private readonly config: ConfigService) {
    this.secure = this.config.getOrThrow<boolean>('AUTH_COOKIE_SECURE');
    this.sameSite = this.config.getOrThrow<'strict' | 'lax' | 'none'>(
      'AUTH_COOKIE_SAME_SITE',
    );
  }

  get accessCookieName(): string {
    return this.secure ? '__Host-access_token' : 'access_token';
  }

  get refreshCookieName(): string {
    return this.secure ? '__Host-refresh_token' : 'refresh_token';
  }

  get csrfCookieName(): string {
    return this.secure ? '__Host-csrf_token' : 'csrf_token';
  }

  setTokenCookies(response: Response, tokens: TokenPair): void {
    const accessTtl = this.config.getOrThrow<number>(
      'AUTH_ACCESS_TOKEN_TTL_SECONDS',
    );

    response.cookie(this.accessCookieName, tokens.accessToken, {
      ...this.baseOptions(true),
      maxAge: accessTtl * 1000,
    });
    response.cookie(this.refreshCookieName, tokens.refreshToken, {
      ...this.baseOptions(true),
      maxAge: Math.max(0, tokens.refreshExpiresAt.getTime() - Date.now()),
    });
  }

  setCsrfCookie(response: Response, currentToken?: string): string {
    const token =
      currentToken && /^[A-Za-z0-9_-]{43}$/.test(currentToken)
        ? currentToken
        : randomBytes(32).toString('base64url');

    response.cookie(this.csrfCookieName, token, {
      ...this.baseOptions(true),
      maxAge: 12 * 60 * 60 * 1000,
    });

    return token;
  }

  clearTokenCookies(response: Response): void {
    response.clearCookie(this.accessCookieName, this.baseOptions(true));
    response.clearCookie(this.refreshCookieName, this.baseOptions(true));
    response.clearCookie(this.csrfCookieName, this.baseOptions(true));
  }

  private baseOptions(httpOnly: boolean): CookieOptions {
    return {
      httpOnly,
      secure: this.secure,
      sameSite: this.sameSite,
      path: '/',
    };
  }
}
