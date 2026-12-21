import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { AuthService } from './auth.service.js';
import { DUMMY_PASSWORD_HASH } from './password-hasher.service.js';

describe('AuthService', () => {
  const user = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER' as const,
    isActive: true,
    passwordHash: 'stored-hash',
  };

  const makeService = () => {
    const tx = {
      authSession: {
        create: jest.fn().mockResolvedValue({ id: 'session-id' }),
        findFirst: jest.fn().mockResolvedValue({
          id: 'session-id',
          expiresAt: new Date(Date.now() + 60_000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      refreshToken: {
        create: jest.fn().mockResolvedValue({ id: 'refresh-row-id' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      passwordResetToken: {
        create: jest.fn().mockResolvedValue({ id: 'reset-row-id' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      authSession: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      refreshToken: {
        findUnique: jest.fn(),
      },
      passwordResetToken: {
        findUnique: jest.fn(),
      },
      $transaction: jest.fn(
        async (callback: (transaction: typeof tx) => unknown) => callback(tx),
      ),
    };
    const users = {
      createCustomer: jest.fn().mockResolvedValue({
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: 'CUSTOMER',
      }),
      findForAuthentication: jest.fn().mockResolvedValue(user),
      findForPasswordReset: jest.fn().mockResolvedValue({
        id: user.id,
        email: user.email,
        isActive: true,
      }),
      findForPasswordChange: jest.fn().mockResolvedValue({
        id: user.id,
        passwordHash: user.passwordHash,
        isActive: true,
      }),
    };
    const passwords = {
      hash: jest.fn().mockResolvedValue('new-password-hash'),
      verify: jest.fn().mockResolvedValue(true),
    };
    const jwt = {
      signAsync: jest.fn().mockResolvedValue('signed-access-token'),
    };
    const configValues: Record<string, string | number> = {
      AUTH_ACCESS_TOKEN_TTL_SECONDS: 900,
      AUTH_REFRESH_TOKEN_TTL_DAYS: 30,
      AUTH_PASSWORD_RESET_TOKEN_TTL_MINUTES: 30,
      AUTH_ISSUER: 'test-issuer',
      AUTH_AUDIENCE: 'test-audience',
      CLIENT_APP_URL: 'http://localhost:5173',
    };
    const config = {
      getOrThrow: jest.fn((key: string) => configValues[key]),
    };
    const resetMailer = {
      sendResetLink: jest.fn().mockResolvedValue(undefined),
    };

    return {
      service: new AuthService(
        prisma as never,
        users as never,
        passwords as never,
        jwt as never,
        config as never,
        resetMailer as never,
      ),
      prisma,
      tx,
      users,
      passwords,
      jwt,
      config,
      resetMailer,
    };
  };

  it('creates a normalized customer and never accepts an input role', async () => {
    const { service, users, passwords } = makeService();
    const result = await service.register({
      name: '  Customer  ',
      email: ' Customer@Example.com ',
      phone: '09876543210',
      password: 'a-long-customer-password',
      passwordConfirmation: 'a-long-customer-password',
    });

    expect(passwords.hash).toHaveBeenCalledWith('a-long-customer-password');
    expect(users.createCustomer).toHaveBeenCalledWith({
      name: 'Customer',
      email: 'customer@example.com',
      phone: '+919876543210',
      passwordHash: 'new-password-hash',
    });
    expect(result.role).toBe('CUSTOMER');
  });

  it('returns a conflict for a duplicate email or phone constraint', async () => {
    const { service, users } = makeService();
    users.createCustomer.mockRejectedValue({ code: 'P2002' });

    await expect(
      service.register({
        name: 'Customer',
        email: 'customer@example.com',
        phone: '9876543210',
        password: 'a-long-customer-password',
        passwordConfirmation: 'a-long-customer-password',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('uses the same generic login failure for unknown and invalid credentials', async () => {
    const { service, users, passwords } = makeService();
    users.findForAuthentication.mockResolvedValue(null);

    await expect(
      service.login({ email: 'missing@example.com', password: 'incorrect' }),
    ).rejects.toThrow(new UnauthorizedException('Invalid email or password.'));
    expect(passwords.verify).toHaveBeenCalledWith(
      DUMMY_PASSWORD_HASH,
      'incorrect',
    );
  });

  it('rejects inactive users even when the password matches', async () => {
    const { service, users } = makeService();
    users.findForAuthentication.mockResolvedValue({
      ...user,
      isActive: false,
    });

    await expect(
      service.login({ email: user.email!, password: 'correct-password' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('creates an opaque refresh token and persists only its hash', async () => {
    const { service, prisma, tx } = makeService();
    const result = await service.login({
      email: user.email!,
      password: 'correct-password',
    });
    const persistedToken =
      tx.refreshToken.create.mock.calls[0]?.[0].data.tokenHash;

    expect(result.user).not.toHaveProperty('passwordHash');
    expect(result.tokens.accessToken).toBe('signed-access-token');
    expect(result.tokens.refreshToken).not.toBe(persistedToken);
    expect(persistedToken).toMatch(/^[a-f0-9]{64}$/);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('rotates a valid refresh token inside a transaction', async () => {
    const { service, prisma, tx } = makeService();
    const expiresAt = new Date(Date.now() + 60_000);
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'old-token-id',
      sessionId: 'session-id',
      expiresAt,
      consumedAt: null,
      revokedAt: null,
      session: {
        userId: user.id,
        expiresAt,
        revokedAt: null,
      },
    });

    const result = await service.refresh('presented-refresh-token');

    expect(result.refreshToken).not.toBe('presented-refresh-token');
    expect(tx.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'old-token-id',
          consumedAt: null,
        }),
      }),
    );
    expect(tx.refreshToken.create).toHaveBeenCalledTimes(1);
    expect(result.refreshExpiresAt).toEqual(expiresAt);
  });

  it('revokes the session when a rotated refresh token is reused', async () => {
    const { service, prisma } = makeService();
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'old-token-id',
      sessionId: 'session-id',
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: new Date(),
      revokedAt: null,
      session: {
        userId: user.id,
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
      },
    });

    await expect(
      service.refresh('reused-refresh-token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'session-id', revokedAt: null },
        data: expect.objectContaining({ revokeReason: 'refresh_token_reuse' }),
      }),
    );
  });

  it('rejects an expired refresh token', async () => {
    const { service, prisma } = makeService();
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'old-token-id',
      sessionId: 'session-id',
      expiresAt: new Date(Date.now() - 1000),
      consumedAt: null,
      revokedAt: null,
      session: {
        userId: user.id,
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
      },
    });

    await expect(
      service.refresh('expired-refresh-token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('logs out gracefully with no token and revokes a known session', async () => {
    const { service, prisma } = makeService();
    await expect(service.logout(undefined)).resolves.toBeUndefined();
    expect(prisma.refreshToken.findUnique).not.toHaveBeenCalled();

    prisma.refreshToken.findUnique.mockResolvedValue({
      sessionId: 'session-id',
    });
    await service.logout('refresh-token');
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'session-id', revokedAt: null },
        data: expect.objectContaining({ revokeReason: 'logout' }),
      }),
    );
  });

  it('sends password recovery through the configured mailer without returning the token', async () => {
    const { service, resetMailer, tx } = makeService();
    await expect(
      service.requestPasswordReset('CUSTOMER@example.com'),
    ).resolves.toBeUndefined();
    expect(tx.passwordResetToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      }),
    );
    const resetUrl = resetMailer.sendResetLink.mock.calls[0]?.[1];
    expect(resetUrl).toContain('#token=');
    expect(resetUrl).not.toContain('tokenHash');
  });

  it('uses the same minimum response duration without sending mail for an unknown account', async () => {
    const { service, users, resetMailer } = makeService();
    users.findForPasswordReset.mockResolvedValue(null);
    const startedAt = Date.now();

    await service.requestPasswordReset('missing@example.com');

    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(290);
    expect(resetMailer.sendResetLink).not.toHaveBeenCalled();
  });

  it('revokes all sessions in the password-reset transaction', async () => {
    const { service, prisma, tx, passwords } = makeService();
    prisma.passwordResetToken.findUnique.mockResolvedValue({
      id: 'reset-id',
      userId: user.id,
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
      revokedAt: null,
    });

    await service.resetPassword({
      token: 'secure-single-use-reset-token-value',
      password: 'a-new-secure-password',
      passwordConfirmation: 'a-new-secure-password',
    });

    expect(passwords.hash).toHaveBeenCalledWith('a-new-secure-password');
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: user.id },
        data: { passwordHash: 'new-password-hash' },
      }),
    );
    expect(tx.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: user.id, revokedAt: null },
        data: expect.objectContaining({ revokeReason: 'password_reset' }),
      }),
    );
  });

  it('rejects expired or already-used password reset tokens', async () => {
    const { service, prisma, tx } = makeService();
    prisma.passwordResetToken.findUnique.mockResolvedValue({
      id: 'expired-reset-id',
      userId: user.id,
      expiresAt: new Date(Date.now() - 1000),
      usedAt: null,
      revokedAt: null,
    });

    await expect(
      service.resetPassword({
        token: 'expired-reset-token',
        password: 'a-new-secure-password',
        passwordConfirmation: 'a-new-secure-password',
      }),
    ).rejects.toThrow('Invalid or expired password reset token.');
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('requires the current password and revokes sessions on change', async () => {
    const { service, tx, passwords } = makeService();
    await service.changePassword(user.id, {
      currentPassword: 'current-password',
      newPassword: 'a-new-secure-password',
      newPasswordConfirmation: 'a-new-secure-password',
    });

    expect(passwords.verify).toHaveBeenCalledWith(
      user.passwordHash,
      'current-password',
    );
    expect(tx.user.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: user.id, revokedAt: null },
        data: expect.objectContaining({ revokeReason: 'password_change' }),
      }),
    );
  });

  it('rejects a password change when the current password is incorrect', async () => {
    const { service, tx, passwords } = makeService();
    passwords.verify.mockResolvedValue(false);

    await expect(
      service.changePassword(user.id, {
        currentPassword: 'wrong-current-password',
        newPassword: 'a-new-secure-password',
        newPasswordConfirmation: 'a-new-secure-password',
      }),
    ).rejects.toThrow('Current password is incorrect.');
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });
});
