import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { JwtAuthGuard } from './jwt-auth.guard.js';

describe('JwtAuthGuard', () => {
  const reflector = { getAllAndOverride: jest.fn() };
  const jwt = { verifyAsync: jest.fn() };
  const config = {
    getOrThrow: (key: string) =>
      key === 'AUTH_ISSUER' ? 'test-issuer' : 'test-audience',
  };
  const cookies = { accessCookieName: 'access_token' };
  const prisma = {
    authSession: {
      findFirst: jest.fn(),
    },
  };
  const guard = new JwtAuthGuard(
    reflector as never,
    jwt as never,
    config as never,
    cookies as never,
    prisma as never,
  );
  const request = {
    cookies: { access_token: 'signed-token' },
    user: undefined as unknown,
  };
  const executionContext = {
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;

  beforeEach(() => {
    reflector.getAllAndOverride.mockReset().mockReturnValue(false);
    jwt.verifyAsync.mockReset().mockResolvedValue({
      sub: 'user-id',
      sid: 'session-id',
      typ: 'access',
    });
    prisma.authSession.findFirst.mockReset().mockResolvedValue({
      user: {
        id: 'user-id',
        name: 'Customer',
        email: 'customer@example.com',
        phone: '+919876543210',
        role: 'CUSTOMER',
      },
    });
    request.user = undefined;
  });

  it('validates the signed token and attaches the server-loaded user', async () => {
    await expect(guard.canActivate(executionContext)).resolves.toBe(true);
    expect(jwt.verifyAsync).toHaveBeenCalledWith(
      'signed-token',
      expect.objectContaining({
        algorithms: ['HS256'],
        issuer: 'test-issuer',
        audience: 'test-audience',
      }),
    );
    expect(request.user).toEqual({
      id: 'user-id',
      name: 'Customer',
      email: 'customer@example.com',
      phone: '+919876543210',
      role: 'CUSTOMER',
    });
  });

  it('rejects missing and expired/invalid access tokens', async () => {
    request.cookies = {};
    await expect(guard.canActivate(executionContext)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    request.cookies = { access_token: 'expired-token' };
    jwt.verifyAsync.mockRejectedValue(new Error('expired'));
    await expect(guard.canActivate(executionContext)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects a valid token with a revoked or expired session', async () => {
    prisma.authSession.findFirst.mockResolvedValue(null);
    await expect(guard.canActivate(executionContext)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
