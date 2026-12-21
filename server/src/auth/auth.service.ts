import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  DUMMY_PASSWORD_HASH,
  PasswordHasher,
} from './password-hasher.service.js';
import { UsersService } from '../users/users.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';
import type { TokenPair } from './auth-cookie.service.js';
import type {
  ChangePasswordInput,
  ResetPasswordInput,
} from './auth.schemas.js';
import { PasswordResetMailer } from './password-reset-mailer.service.js';
import { normalizePhoneNumber } from '../common/phone-number.js';

export interface AuthUser {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  role: 'CUSTOMER' | 'ADMIN';
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly passwords: PasswordHasher,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly resetMailer: PasswordResetMailer,
  ) {}

  async register(input: RegisterInput): Promise<AuthUser> {
    const email = input.email.trim().toLowerCase();
    const phone = normalizePhoneNumber(input.phone);
    const passwordHash = await this.passwords.hash(input.password);

    try {
      return await this.users.createCustomer({
        name: input.name.trim(),
        email,
        phone,
        passwordHash,
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException(
          'An account with this email or phone number already exists.',
        );
      }

      throw error;
    }
  }

  async login(
    input: LoginInput,
  ): Promise<{ user: AuthUser; tokens: TokenPair }> {
    const email = input.email.trim().toLowerCase();
    const user = await this.users.findForAuthentication(email);
    const passwordMatches = await this.passwords.verify(
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
      input.password,
    );

    if (!user || !passwordMatches || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const tokens = await this.createSession(user.id);
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
      tokens,
    };
  }

  async refresh(rawRefreshToken: string | undefined): Promise<TokenPair> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Authentication required.');
    }

    const tokenHash = this.hashToken(rawRefreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        sessionId: true,
        expiresAt: true,
        consumedAt: true,
        revokedAt: true,
        session: {
          select: {
            userId: true,
            expiresAt: true,
            revokedAt: true,
          },
        },
      },
    });

    if (!stored) {
      throw new UnauthorizedException('Authentication required.');
    }

    if (stored.consumedAt) {
      await this.revokeSession(stored.sessionId, 'refresh_token_reuse');
      throw new UnauthorizedException('Authentication required.');
    }

    const now = new Date();
    if (
      stored.revokedAt ||
      stored.session.revokedAt ||
      stored.expiresAt <= now ||
      stored.session.expiresAt <= now
    ) {
      throw new UnauthorizedException('Authentication required.');
    }

    const nextRefreshToken = this.createRefreshToken();
    const nextTokenHash = this.hashToken(nextRefreshToken);
    const rotation = await this.prisma.$transaction(async (transaction) => {
      const activeSession = await transaction.authSession.findFirst({
        where: {
          id: stored.sessionId,
          userId: stored.session.userId,
          revokedAt: null,
          expiresAt: { gt: now },
          user: { isActive: true },
        },
        select: { id: true, expiresAt: true },
      });

      if (!activeSession) {
        return 'invalid' as const;
      }

      const sessionUpdate = await transaction.authSession.updateMany({
        where: {
          id: activeSession.id,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { lastUsedAt: now },
      });

      if (sessionUpdate.count !== 1) {
        return 'invalid' as const;
      }

      const consumedToken = await transaction.refreshToken.updateMany({
        where: {
          id: stored.id,
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });

      if (consumedToken.count !== 1) {
        await transaction.authSession.updateMany({
          where: { id: stored.sessionId, revokedAt: null },
          data: {
            revokedAt: now,
            revokeReason: 'refresh_token_reuse',
          },
        });
        return 'reused' as const;
      }

      await transaction.refreshToken.create({
        data: {
          sessionId: stored.sessionId,
          tokenHash: nextTokenHash,
          expiresAt: activeSession.expiresAt,
        },
      });

      return 'rotated' as const;
    });

    if (rotation !== 'rotated') {
      throw new UnauthorizedException('Authentication required.');
    }

    return {
      accessToken: await this.createAccessToken(
        stored.session.userId,
        stored.sessionId,
      ),
      refreshToken: nextRefreshToken,
      refreshExpiresAt: stored.session.expiresAt,
    };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }

    const token = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hashToken(rawRefreshToken) },
      select: { sessionId: true },
    });

    if (token) {
      await this.revokeSession(token.sessionId, 'logout');
    }
  }

  async requestPasswordReset(emailInput: string): Promise<void> {
    const requestStartedAt = Date.now();
    const email = emailInput.trim().toLowerCase();
    const user = await this.users.findForPasswordReset(email);
    if (!user?.isActive || !user.email) {
      await this.waitForPasswordResetResponseFloor(requestStartedAt);
      return;
    }

    const rawToken = this.createRefreshToken();
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() +
        this.config.getOrThrow<number>(
          'AUTH_PASSWORD_RESET_TOKEN_TTL_MINUTES',
        ) *
          60 *
          1000,
    );
    const tokenHash = this.hashToken(rawToken);

    await this.prisma.$transaction(async (transaction) => {
      await transaction.passwordResetToken.updateMany({
        where: {
          userId: user.id,
          usedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      await transaction.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });
    });

    const resetUrl = new URL(
      '/reset-password',
      this.config.getOrThrow<string>('CLIENT_APP_URL'),
    );
    resetUrl.hash = new URLSearchParams({ token: rawToken }).toString();

    void this.resetMailer
      .sendResetLink(user.email, resetUrl.toString())
      .catch((error: unknown) => {
        this.logger.error(
          'Password reset email delivery failed.',
          error instanceof Error ? error.name : 'UnknownError',
        );
      });
    await this.waitForPasswordResetResponseFloor(requestStartedAt);
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const now = new Date();
    const tokenHash = this.hashToken(input.token);
    const resetToken = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        usedAt: true,
        revokedAt: true,
      },
    });

    if (
      !resetToken ||
      resetToken.usedAt ||
      resetToken.revokedAt ||
      resetToken.expiresAt <= now
    ) {
      throw new BadRequestException('Invalid or expired password reset token.');
    }

    const passwordHash = await this.passwords.hash(input.password);
    const resetSucceeded = await this.prisma.$transaction(
      async (transaction) => {
        const claimedToken = await transaction.passwordResetToken.updateMany({
          where: {
            id: resetToken.id,
            usedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });

        if (claimedToken.count !== 1) {
          return false;
        }

        await transaction.user.update({
          where: { id: resetToken.userId },
          data: { passwordHash },
        });
        await transaction.passwordResetToken.updateMany({
          where: {
            userId: resetToken.userId,
            id: { not: resetToken.id },
            usedAt: null,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
        await transaction.authSession.updateMany({
          where: { userId: resetToken.userId, revokedAt: null },
          data: { revokedAt: now, revokeReason: 'password_reset' },
        });

        return true;
      },
    );

    if (!resetSucceeded) {
      throw new BadRequestException('Invalid or expired password reset token.');
    }
  }

  async changePassword(
    userId: string,
    input: ChangePasswordInput,
  ): Promise<void> {
    const user = await this.users.findForPasswordChange(userId);
    if (!user?.isActive) {
      throw new UnauthorizedException('Authentication required.');
    }

    if (
      !(await this.passwords.verify(user.passwordHash, input.currentPassword))
    ) {
      throw new BadRequestException('Current password is incorrect.');
    }

    const passwordHash = await this.passwords.hash(input.newPassword);
    const now = new Date();
    const changed = await this.prisma.$transaction(async (transaction) => {
      const updatedUser = await transaction.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash },
        data: { passwordHash },
      });

      if (updatedUser.count !== 1) {
        return false;
      }

      await transaction.authSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now, revokeReason: 'password_change' },
      });

      return true;
    });

    if (!changed) {
      throw new BadRequestException(
        'Password changed concurrently; authenticate again and retry.',
      );
    }
  }

  private async createSession(userId: string): Promise<TokenPair> {
    const now = new Date();
    const refreshExpiresAt = new Date(
      now.getTime() +
        this.config.getOrThrow<number>('AUTH_REFRESH_TOKEN_TTL_DAYS') *
          24 *
          60 *
          60 *
          1000,
    );
    const refreshToken = this.createRefreshToken();
    const session = await this.prisma.$transaction(async (transaction) => {
      const createdSession = await transaction.authSession.create({
        data: {
          userId,
          expiresAt: refreshExpiresAt,
        },
        select: { id: true },
      });

      await transaction.refreshToken.create({
        data: {
          sessionId: createdSession.id,
          tokenHash: this.hashToken(refreshToken),
          expiresAt: refreshExpiresAt,
        },
      });

      return createdSession;
    });

    return {
      accessToken: await this.createAccessToken(userId, session.id),
      refreshToken,
      refreshExpiresAt,
    };
  }

  private createRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private async createAccessToken(userId: string, sessionId: string) {
    return this.jwt.signAsync(
      {
        sub: userId,
        sid: sessionId,
        typ: 'access',
        jti: randomUUID(),
      },
      {
        algorithm: 'HS256',
        expiresIn: this.config.getOrThrow<number>(
          'AUTH_ACCESS_TOKEN_TTL_SECONDS',
        ),
        issuer: this.config.getOrThrow<string>('AUTH_ISSUER'),
        audience: this.config.getOrThrow<string>('AUTH_AUDIENCE'),
      },
    );
  }

  private async revokeSession(
    sessionId: string,
    reason: string,
  ): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
  }

  private async waitForPasswordResetResponseFloor(
    requestStartedAt: number,
  ): Promise<void> {
    const remaining = 300 - (Date.now() - requestStartedAt);
    if (remaining > 0) {
      await delay(remaining);
    }
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    );
  }
}
