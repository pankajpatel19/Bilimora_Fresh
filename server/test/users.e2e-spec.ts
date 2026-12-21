import { INestApplication, ExecutionContext } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AuthenticatedUser } from '../src/auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('UsersController (e2e)', () => {
  const user: AuthenticatedUser = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const updatedProfile = { ...user, name: 'Updated Customer' };
  const address = {
    id: '00000000-0000-4000-8000-000000000002',
    label: 'Home',
    recipientName: 'Customer',
    recipientPhone: '+919876543210',
    addressLine1: '12 Market Road',
    addressLine2: null,
    locality: 'Bilimora',
    city: 'Bilimora',
    state: 'Gujarat',
    postalCode: '396321',
    deliveryInstructions: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
  const prisma = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    user: {
      update: jest.fn().mockResolvedValue(updatedProfile),
    },
    address: {
      findMany: jest.fn().mockResolvedValue([address]),
      findFirst: jest.fn().mockResolvedValue(address),
      create: jest.fn().mockResolvedValue(address),
      update: jest.fn().mockResolvedValue(address),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    prisma.user.update.mockResolvedValue(updatedProfile);
    prisma.address.findMany.mockResolvedValue([address]);
    prisma.address.findFirst.mockResolvedValue(address);
    prisma.address.create.mockResolvedValue(address);
    prisma.address.update.mockResolvedValue(address);
    prisma.address.deleteMany.mockResolvedValue({ count: 1 });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(JwtAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          context
            .switchToHttp()
            .getRequest<{ user?: AuthenticatedUser }>().user = user;
          return true;
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    await app.init();
  });

  it('updates the authenticated customer profile and rejects role changes', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const csrfToken = csrfResponse.body.csrfToken as string;
    const origin = 'http://localhost:5173';

    const response = await client
      .patch('/users/me')
      .set('Origin', origin)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Updated Customer' })
      .expect(200);

    expect(response.body).toEqual(updatedProfile);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: user.id },
        data: { name: 'Updated Customer' },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
        },
      }),
    );

    await client
      .patch('/users/me')
      .set('Origin', origin)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Updated Customer', role: 'ADMIN' })
      .expect(400);

    expect(prisma.user.update).toHaveBeenCalledTimes(1);
  });

  it('creates, lists, updates, and deletes only the authenticated customer addresses', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const csrfToken = csrfResponse.body.csrfToken as string;
    const origin = 'http://localhost:5173';
    const headers = {
      Origin: origin,
      'X-CSRF-Token': csrfToken,
    };
    const addressInput = {
      label: 'Home',
      recipientName: 'Customer',
      recipientPhone: '9876543210',
      addressLine1: '12 Market Road',
      locality: 'Bilimora',
      city: 'Bilimora',
      state: 'Gujarat',
      postalCode: '396321',
    };

    const created = await client
      .post('/users/me/addresses')
      .set(headers)
      .send(addressInput)
      .expect(201);
    expect(created.body.id).toBe(address.id);
    expect(prisma.address.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: user.id,
          recipientPhone: '+919876543210',
        }),
      }),
    );

    const listed = await client
      .get('/users/me/addresses')
      .set('Origin', origin)
      .expect(200);
    expect(listed.body).toHaveLength(1);
    expect(prisma.address.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: user.id } }),
    );

    await client
      .patch(`/users/me/addresses/${address.id}`)
      .set(headers)
      .send({ locality: 'Updated locality' })
      .expect(200);
    expect(prisma.address.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: address.id, userId: user.id },
      }),
    );

    await client
      .delete(`/users/me/addresses/${address.id}`)
      .set(headers)
      .expect(204);
    expect(prisma.address.deleteMany).toHaveBeenCalledWith({
      where: { id: address.id, userId: user.id },
    });
  });

  afterEach(async () => {
    await app?.close();
  });
});
