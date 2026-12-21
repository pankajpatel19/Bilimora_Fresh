import { INestApplication, Controller, Get } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CurrentUser } from '../src/auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../src/auth/decorators/current-user.decorator.js';
import { Roles } from '../src/auth/decorators/roles.decorator.js';
import { PasswordResetMailer } from '../src/auth/password-reset-mailer.service.js';
import { PasswordHasher } from '../src/auth/password-hasher.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

@Controller('__test/admin')
class AdminTestController {
  @Get()
  @Roles('ADMIN')
  getAdmin(@CurrentUser() user: AuthenticatedUser) {
    return { role: user.role };
  }
}

describe('Authentication HTTP integration', () => {
  let app: INestApplication<App> | undefined;
  let agent: ReturnType<typeof request.agent>;
  let csrfToken: string;
  let userRole: 'CUSTOMER' | 'ADMIN';

  const publicUser = () => ({
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: userRole,
  });

  const transaction = {
    authSession: {
      create: jest.fn().mockResolvedValue({ id: 'session-id' }),
      findFirst: jest.fn().mockResolvedValue({
        id: 'session-id',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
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
  const prismaMock = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $transaction: jest.fn(
      async (callback: (tx: typeof transaction) => unknown) =>
        callback(transaction),
    ),
    user: {
      findUnique: jest.fn(async ({ where }: { where: { email?: string } }) =>
        where.email === 'customer@example.com'
          ? {
              ...publicUser(),
              passwordHash: '$stored-hash',
              isActive: true,
            }
          : null,
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: publicUser().id,
        name: data.name,
        email: data.email,
        phone: data.phone,
        role: 'CUSTOMER',
      })),
    },
    authSession: {
      findFirst: jest.fn(async (args: { select?: { user?: unknown } }) =>
        args.select?.user
          ? { user: publicUser() }
          : {
              id: 'session-id',
              expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            },
      ),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    refreshToken: {
      findUnique: jest.fn(async () => ({
        id: 'refresh-row-id',
        sessionId: 'session-id',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        consumedAt: null,
        revokedAt: null,
        session: {
          userId: publicUser().id,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          revokedAt: null,
        },
      })),
    },
    passwordResetToken: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
  };
  const passwordHasherMock = {
    hash: jest.fn().mockResolvedValue('$new-hash'),
    verify: jest.fn(
      async (hash: string, password: string) =>
        hash === '$stored-hash' && password === 'correct-password',
    ),
  };
  const resetMailerMock = {
    sendResetLink: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    userRole = 'CUSTOMER';
    jest.clearAllMocks();
    passwordHasherMock.verify.mockImplementation(
      async (hash: string, password: string) =>
        hash === '$stored-hash' && password === 'correct-password',
    );
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [AdminTestController],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(PasswordHasher)
      .useValue(passwordHasherMock)
      .overrideProvider(PasswordResetMailer)
      .useValue(resetMailerMock)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    await app.init();
    agent = request.agent(app.getHttpServer());

    const csrfResponse = await agent.get('/auth/csrf').expect(200);
    csrfToken = csrfResponse.body.csrfToken as string;
  });

  afterEach(async () => {
    await app?.close();
  });

  it('registers customers only and excludes password hashes from the response', async () => {
    const response = await agent
      .post('/auth/register')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Customer',
        email: 'customer@example.com',
        phone: '9876543210',
        password: 'a-long-customer-password',
        passwordConfirmation: 'a-long-customer-password',
      })
      .expect(201);

    expect(response.body.role).toBe('CUSTOMER');
    expect(response.body).not.toHaveProperty('passwordHash');
    expect(prismaMock.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: 'CUSTOMER' }),
      }),
    );
  });

  it('rejects role assignment attempts and missing CSRF tokens', async () => {
    await agent
      .post('/auth/register')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Customer',
        email: 'customer@example.com',
        phone: '9876543210',
        password: 'a-long-customer-password',
        passwordConfirmation: 'a-long-customer-password',
        role: 'ADMIN',
      })
      .expect(400);

    await request(app!.getHttpServer())
      .post('/auth/login')
      .send({ email: 'customer@example.com', password: 'correct-password' })
      .expect(403);
  });

  it('rate limits repeated login attempts before CSRF checks', async () => {
    const responses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await request(app!.getHttpServer())
        .post('/auth/login')
        .send({ email: 'customer@example.com', password: 'wrong-password' });
      responses.push(response.status);
    }

    expect(responses.slice(0, 5)).toEqual([403, 403, 403, 403, 403]);
    expect(responses[5]).toBe(429);
  });

  it('sets only HTTP-only auth cookies and returns a safe user profile', async () => {
    const response = await agent
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .send({
        email: 'customer@example.com',
        password: 'correct-password',
      })
      .expect(200);

    expect(response.body.user).toEqual(publicUser());
    expect(response.body).not.toHaveProperty('accessToken');
    expect(response.body.user).not.toHaveProperty('passwordHash');
    const cookies = response.headers['set-cookie'] as string[];
    expect(
      cookies.some((cookie) => /access_token=.*HttpOnly/i.test(cookie)),
    ).toBe(true);
    expect(
      cookies.some((cookie) => /refresh_token=.*HttpOnly/i.test(cookie)),
    ).toBe(true);
  });

  it('returns the same unauthorized response for unknown and incorrect credentials', async () => {
    passwordHasherMock.verify.mockResolvedValue(false);
    const first = await agent
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'customer@example.com', password: 'wrong-password' })
      .expect(401);
    const second = await agent
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'missing@example.com', password: 'wrong-password' })
      .expect(401);

    expect(first.body).toEqual(second.body);
  });

  it('requires authentication for /auth/me and rejects invalid access tokens', async () => {
    await request(app!.getHttpServer()).get('/auth/me').expect(401);
    await request(app!.getHttpServer())
      .get('/auth/me')
      .set('Cookie', 'access_token=invalid')
      .expect(401);
  });

  it('returns the current user and enforces an admin-only route', async () => {
    await agent
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'customer@example.com', password: 'correct-password' })
      .expect(200);

    await agent
      .get('/auth/me')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toEqual(publicUser());
        expect(body).not.toHaveProperty('passwordHash');
      });
    await agent.get('/__test/admin').expect(403);

    userRole = 'ADMIN';
    await agent.get('/__test/admin').expect(200, { role: 'ADMIN' });
  });

  it('rotates refresh cookies and logout clears them', async () => {
    await agent
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'customer@example.com', password: 'correct-password' })
      .expect(200);

    const refresh = await agent
      .post('/auth/refresh')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .expect(200);
    expect(refresh.body).toEqual({ message: 'Session refreshed.' });
    expect(refresh.headers['set-cookie']).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/refresh_token=.*HttpOnly/i),
      ]),
    );

    const logout = await agent
      .post('/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .expect(204);
    expect(logout.headers['set-cookie']).toEqual(
      expect.arrayContaining([expect.stringMatching(/refresh_token=;/i)]),
    );
  });

  it('returns an enumeration-safe response for password recovery', async () => {
    const response = await agent
      .post('/auth/forgot-password')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'missing@example.com' })
      .expect(202);

    expect(response.body).toEqual({
      message:
        'If an account exists, password reset instructions will be sent.',
    });
  });

  it('uses the same password-recovery response for a registered account', async () => {
    const response = await agent
      .post('/auth/forgot-password')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'customer@example.com' })
      .expect(202);

    expect(response.body).toEqual({
      message:
        'If an account exists, password reset instructions will be sent.',
    });
    expect(resetMailerMock.sendResetLink).toHaveBeenCalledTimes(1);
    expect(resetMailerMock.sendResetLink.mock.calls[0]?.[1]).toContain(
      '#token=',
    );
  });
});
