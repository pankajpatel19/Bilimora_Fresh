import { INestApplication, ExecutionContext } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import type { AuthenticatedUser } from '../src/auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard.js';
import { AppModule } from '../src/app.module.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('DeliveryController (e2e)', () => {
  const user: AuthenticatedUser = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const orderId = '00000000-0000-4000-8000-000000000020';
  const deliveryId = '00000000-0000-4000-8000-000000000030';
  const delivery = {
    id: deliveryId,
    orderId,
    status: 'PENDING',
    recipientName: 'Customer',
    recipientPhone: '+919876543210',
    addressLine1: '12 Market Road',
    addressLine2: null,
    locality: 'Bilimora',
    city: 'Bilimora',
    state: 'Gujarat',
    postalCode: '396321',
    deliveryInstructions: null,
    deliveryCharge: new Prisma.Decimal('0.00'),
    scheduledAt: null,
    deliveredAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    order: {
      orderNumber: 'BF0123456789ABCDEF0123456789AB',
      status: 'CONFIRMED',
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
      },
    },
  };
  const transaction = {
    delivery: {
      findUnique: jest.fn().mockResolvedValue({
        id: deliveryId,
        status: 'PENDING',
        order: { status: 'CONFIRMED' },
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        ...delivery,
        status: 'ASSIGNED',
      }),
    },
    order: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
    },
    payment: {
      updateMany: jest.fn(),
    },
  };
  const prisma = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $transaction: jest
      .fn()
      .mockImplementation(
        async (
          operation: (
            transactionClient: Prisma.TransactionClient,
          ) => Promise<unknown>,
        ) => operation(transaction as unknown as Prisma.TransactionClient),
      ),
    delivery: {
      findMany: jest.fn().mockResolvedValue([delivery]),
      count: jest.fn().mockResolvedValue(1),
      findUnique: jest.fn().mockResolvedValue({
        id: deliveryId,
        status: 'PENDING',
        order: { status: 'CONFIRMED' },
      }),
      findFirst: jest.fn().mockResolvedValue(delivery),
    },
    order: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
    },
    payment: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
    },
  };
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    user.role = 'CUSTOMER';
    transaction.delivery.findUnique.mockResolvedValue({
      id: deliveryId,
      status: 'PENDING',
      order: { status: 'CONFIRMED' },
    });
    transaction.delivery.updateMany.mockResolvedValue({ count: 1 });
    transaction.delivery.findUniqueOrThrow.mockResolvedValue({
      ...delivery,
      status: 'ASSIGNED',
    });
    prisma.delivery.findMany.mockResolvedValue([delivery]);
    prisma.delivery.count.mockResolvedValue(1);
    prisma.delivery.findUnique.mockResolvedValue({
      id: deliveryId,
      status: 'PENDING',
      order: { status: 'CONFIRMED' },
    });
    prisma.delivery.findFirst.mockResolvedValue(delivery);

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

  it('lets customers read only deliveries belonging to their orders', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const response = await request(app.getHttpServer())
      .get(`/delivery/orders/${orderId}`)
      .expect(200);
    expect(response.body).toMatchObject({
      orderId,
      status: 'PENDING',
      deliveryCharge: '0.00',
      postalCode: '396321',
    });
    expect(prisma.delivery.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { orderId, order: { is: { userId: user.id } } },
      }),
    );

    prisma.delivery.findFirst.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get(`/delivery/orders/${orderId}`)
      .expect(404);
  });

  it('protects admin delivery operations and allows assignment with CSRF', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    await request(app.getHttpServer()).get('/delivery/admin').expect(403);

    user.role = 'ADMIN';
    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const headers = {
      Origin: 'http://localhost:5173',
      'X-CSRF-Token': csrfResponse.body.csrfToken as string,
    };

    const response = await client
      .patch(`/delivery/admin/orders/${orderId}/status`)
      .set(headers)
      .send({ status: 'ASSIGNED' })
      .expect(200);
    expect(response.body).toMatchObject({
      id: deliveryId,
      status: 'ASSIGNED',
    });
    expect(transaction.delivery.updateMany).toHaveBeenCalledWith({
      where: { id: deliveryId, status: 'PENDING' },
      data: { status: 'ASSIGNED' },
    });
  });

  afterEach(async () => {
    await app?.close();
  });
});
