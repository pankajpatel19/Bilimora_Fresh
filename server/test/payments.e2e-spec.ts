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

describe('PaymentsController (e2e)', () => {
  const user: AuthenticatedUser = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const orderId = '00000000-0000-4000-8000-000000000020';
  const paymentId = '00000000-0000-4000-8000-000000000030';
  const payment = {
    id: paymentId,
    method: 'CASH_ON_DELIVERY',
    status: 'PENDING',
    amount: new Prisma.Decimal('25.50'),
    paidAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };
  const transaction = {
    order: {
      findUnique: jest.fn().mockResolvedValue({
        id: orderId,
        status: 'OUT_FOR_DELIVERY',
      }),
    },
    payment: {
      findFirst: jest.fn().mockResolvedValue({
        id: paymentId,
        status: 'PENDING',
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        ...payment,
        status: 'PAID',
        paidAt: new Date('2026-01-02T00:00:00Z'),
      }),
    },
  };
  const prisma = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    order: {
      findUnique: jest.fn().mockResolvedValue({
        id: orderId,
        orderNumber: 'BF0123456789ABCDEF0123456789AB',
      }),
      findFirst: jest.fn().mockResolvedValue({
        id: orderId,
        orderNumber: 'BF0123456789ABCDEF0123456789AB',
      }),
    },
    payment: {
      findMany: jest.fn().mockResolvedValue([payment]),
    },
    $transaction: jest
      .fn()
      .mockImplementation(
        async (
          operation: (
            transactionClient: Prisma.TransactionClient,
          ) => Promise<unknown>,
        ) => operation(transaction as unknown as Prisma.TransactionClient),
      ),
  };
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    user.role = 'CUSTOMER';
    prisma.order.findUnique.mockResolvedValue({
      id: orderId,
      orderNumber: 'BF0123456789ABCDEF0123456789AB',
    });
    prisma.order.findFirst.mockResolvedValue({
      id: orderId,
      orderNumber: 'BF0123456789ABCDEF0123456789AB',
    });
    prisma.payment.findMany.mockResolvedValue([payment]);
    transaction.order.findUnique.mockResolvedValue({
      id: orderId,
      status: 'OUT_FOR_DELIVERY',
    });
    transaction.payment.findFirst.mockResolvedValue({
      id: paymentId,
      status: 'PENDING',
    });
    transaction.payment.updateMany.mockResolvedValue({ count: 1 });
    transaction.payment.findUniqueOrThrow.mockResolvedValue({
      ...payment,
      status: 'PAID',
      paidAt: new Date('2026-01-02T00:00:00Z'),
    });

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

  it('lets customers read payment data only for their own order', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const response = await request(app.getHttpServer())
      .get(`/payments/orders/${orderId}`)
      .expect(200);
    expect(response.body).toMatchObject({
      orderId,
      payments: [{ method: 'CASH_ON_DELIVERY', amount: '25.50' }],
    });
    expect(prisma.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: orderId, userId: user.id } }),
    );
  });

  it('requires an admin to record collected COD after dispatch with CSRF protection', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    await request(app.getHttpServer())
      .post(`/payments/admin/orders/${orderId}/cod-collection`)
      .expect(403);

    user.role = 'ADMIN';
    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const headers = {
      Origin: 'http://localhost:5173',
      'X-CSRF-Token': csrfResponse.body.csrfToken as string,
    };

    const response = await client
      .post(`/payments/admin/orders/${orderId}/cod-collection`)
      .set(headers)
      .expect(200);

    expect(response.body).toMatchObject({
      id: paymentId,
      status: 'PAID',
      amount: '25.50',
    });
    expect(transaction.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: paymentId, status: 'PENDING' },
      }),
    );
  });

  afterEach(async () => {
    await app?.close();
  });
});
