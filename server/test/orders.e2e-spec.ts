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
import { InventoryService } from '../src/inventory/inventory.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('OrdersController (e2e)', () => {
  const user: AuthenticatedUser = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const orderId = '00000000-0000-4000-8000-000000000040';
  const productId = '00000000-0000-4000-8000-000000000030';
  const addressId = '00000000-0000-4000-8000-000000000020';
  const order = {
    id: orderId,
    orderNumber: 'BF0123456789ABCDEF0123456789AB',
    status: 'PENDING',
    itemSubtotal: new Prisma.Decimal('10.00'),
    total: new Prisma.Decimal('10.00'),
    customerNote: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    items: [
      {
        id: '00000000-0000-4000-8000-000000000050',
        productId,
        productName: 'Potato',
        unit: 'KILOGRAM',
        quantity: new Prisma.Decimal('0.500'),
        unitPrice: new Prisma.Decimal('20.00'),
        lineTotal: new Prisma.Decimal('10.00'),
      },
    ],
    payments: [
      {
        id: '00000000-0000-4000-8000-000000000070',
        method: 'CASH_ON_DELIVERY',
        status: 'PENDING',
        amount: new Prisma.Decimal('10.00'),
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    ],
    delivery: {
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
    },
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
    },
  };
  const address = {
    recipientName: 'Customer',
    recipientPhone: '+919876543210',
    addressLine1: '12 Market Road',
    addressLine2: null,
    locality: 'Bilimora',
    city: 'Bilimora',
    state: 'Gujarat',
    postalCode: '396321',
    deliveryInstructions: null,
  };
  const cart = {
    id: '00000000-0000-4000-8000-000000000080',
    items: [
      {
        productId,
        quantity: new Prisma.Decimal('0.500'),
        product: {
          id: productId,
          name: 'Potato',
          unit: 'KILOGRAM',
          unitPrice: new Prisma.Decimal('20.00'),
          stockQuantity: new Prisma.Decimal('3.000'),
          status: 'ACTIVE',
          category: { isActive: true },
        },
      },
    ],
  };
  const transaction = {
    order: {
      findUnique: jest.fn().mockResolvedValue(null),
      findUniqueOrThrow: jest.fn().mockResolvedValue(order),
      findFirst: jest.fn().mockResolvedValue({
        id: orderId,
        status: 'PENDING',
        items: [
          {
            productId,
            quantity: new Prisma.Decimal('0.500'),
            unit: 'KILOGRAM',
          },
        ],
      }),
      create: jest.fn().mockResolvedValue(order),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    address: {
      findFirst: jest.fn().mockResolvedValue(address),
    },
    cart: {
      findUnique: jest.fn().mockResolvedValue(cart),
    },
    cartItem: {
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    delivery: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    payment: {
      findFirst: jest.fn().mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000070',
        status: 'PENDING',
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000070',
        method: 'CASH_ON_DELIVERY',
        status: 'PAID',
        amount: new Prisma.Decimal('10.00'),
        paidAt: new Date('2026-01-01T00:00:00Z'),
        createdAt: new Date('2026-01-01T00:00:00Z'),
      }),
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
    order: {
      findUnique: jest.fn().mockResolvedValue(null),
      findUniqueOrThrow: jest.fn().mockResolvedValue(order),
      findMany: jest.fn().mockResolvedValue([order]),
      findFirst: jest.fn().mockResolvedValue(order),
      count: jest.fn().mockResolvedValue(1),
    },
    payment: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: '00000000-0000-4000-8000-000000000070',
          method: 'CASH_ON_DELIVERY',
          status: 'PENDING',
          amount: new Prisma.Decimal('10.00'),
          paidAt: null,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      ]),
    },
  };
  const inventory = {
    reserveStock: jest.fn().mockResolvedValue(undefined),
    restoreStock: jest.fn().mockResolvedValue(undefined),
  };
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    user.role = 'CUSTOMER';
    transaction.order.findUnique.mockResolvedValue(null);
    transaction.order.findUniqueOrThrow.mockResolvedValue(order);
    transaction.order.findFirst.mockResolvedValue({
      id: orderId,
      status: 'PENDING',
      items: [
        {
          productId,
          quantity: new Prisma.Decimal('0.500'),
          unit: 'KILOGRAM',
        },
      ],
    });
    transaction.order.create.mockResolvedValue(order);
    transaction.order.updateMany.mockResolvedValue({ count: 1 });
    transaction.address.findFirst.mockResolvedValue(address);
    transaction.cart.findUnique.mockResolvedValue(cart);
    transaction.cartItem.deleteMany.mockResolvedValue({ count: 1 });
    transaction.delivery.updateMany.mockResolvedValue({ count: 1 });
    transaction.payment.findFirst.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000070',
      status: 'PENDING',
    });
    transaction.payment.updateMany.mockResolvedValue({ count: 1 });
    transaction.payment.findUniqueOrThrow.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000070',
      method: 'CASH_ON_DELIVERY',
      status: 'PAID',
      amount: new Prisma.Decimal('10.00'),
      paidAt: new Date('2026-01-01T00:00:00Z'),
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    prisma.order.findUnique.mockResolvedValue(null);
    prisma.order.findUniqueOrThrow.mockResolvedValue(order);
    prisma.order.findMany.mockResolvedValue([order]);
    prisma.order.findFirst.mockResolvedValue(order);
    prisma.order.count.mockResolvedValue(1);
    inventory.reserveStock.mockResolvedValue(undefined);
    inventory.restoreStock.mockResolvedValue(undefined);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(InventoryService)
      .useValue(inventory)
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

  it('creates a checkout using a required idempotency key and CSRF validation', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const headers = {
      Origin: 'http://localhost:5173',
      'X-CSRF-Token': csrfResponse.body.csrfToken as string,
      'Idempotency-Key': '00000000-0000-4000-8000-000000000060',
    };

    const response = await client
      .post('/orders')
      .set(headers)
      .send({ addressId })
      .expect(201);
    expect(response.body).toMatchObject({
      id: orderId,
      status: 'PENDING',
      itemSubtotal: '10.00',
      payments: [{ method: 'CASH_ON_DELIVERY' }],
      delivery: { postalCode: '396321', deliveryCharge: '0.00' },
    });
    expect(inventory.reserveStock).toHaveBeenCalled();
    expect(transaction.cartItem.deleteMany).toHaveBeenCalled();

    await client
      .post('/orders')
      .set({
        Origin: 'http://localhost:5173',
        'X-CSRF-Token': headers['X-CSRF-Token'],
      })
      .send({ addressId })
      .expect(400);
  });

  it('limits customer order detail to the authenticated owner and protects admin listing', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    await request(app.getHttpServer()).get(`/orders/${orderId}`).expect(200);
    expect(prisma.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: orderId, userId: user.id },
      }),
    );
    await request(app.getHttpServer()).get('/orders/admin').expect(403);

    user.role = 'ADMIN';
    const response = await request(app.getHttpServer())
      .get('/orders/admin')
      .expect(200);
    expect(response.body.items[0].user).toMatchObject({
      id: user.id,
      phone: user.phone,
    });
  });

  it('returns not found when a customer requests another customer order', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    prisma.order.findFirst.mockResolvedValue(null);

    await request(app.getHttpServer()).get(`/orders/${orderId}`).expect(404);
    expect(prisma.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: orderId, userId: user.id },
      }),
    );
  });

  it('allows customer cancellation only through the customer-scoped route', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const headers = {
      Origin: 'http://localhost:5173',
      'X-CSRF-Token': csrfResponse.body.csrfToken as string,
    };

    await client.post(`/orders/${orderId}/cancel`).set(headers).expect(200);
    expect(inventory.restoreStock).toHaveBeenCalled();
    expect(transaction.delivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'CANCELLED' } }),
    );
  });

  it('allows admins to advance orders through the status endpoint', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    user.role = 'ADMIN';
    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const headers = {
      Origin: 'http://localhost:5173',
      'X-CSRF-Token': csrfResponse.body.csrfToken as string,
    };

    await client
      .patch(`/orders/admin/${orderId}/status`)
      .set(headers)
      .send({ status: 'CONFIRMED' })
      .expect(200);
    expect(transaction.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: orderId, status: 'PENDING' },
        data: { status: 'CONFIRMED' },
      }),
    );
  });

  afterEach(async () => {
    await app?.close();
  });
});
