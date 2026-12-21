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
import { ProductsService } from '../src/products/products.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('CartController (e2e)', () => {
  const user: AuthenticatedUser = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const productId = '00000000-0000-4000-8000-000000000001';
  const cartId = '00000000-0000-4000-8000-000000000020';
  const cartSnapshot = {
    id: cartId,
    items: [
      {
        id: '00000000-0000-4000-8000-000000000030',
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
          images: [],
        },
      },
    ],
  };
  const transaction = {
    cart: {
      upsert: jest.fn().mockResolvedValue({ id: cartId }),
      findUnique: jest.fn().mockResolvedValue(cartSnapshot),
    },
    cartItem: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn(),
      create: jest.fn().mockResolvedValue(undefined),
      update: jest.fn(),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const runTransaction = async (
    operation: (
      transactionClient: Prisma.TransactionClient,
    ) => Promise<unknown>,
  ) => operation(transaction as unknown as Prisma.TransactionClient);
  const prisma = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $transaction: jest.fn(runTransaction),
    cart: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
  };
  const products = {
    findForCart: jest.fn().mockResolvedValue({
      id: productId,
      name: 'Potato',
      unit: 'KILOGRAM',
      unitPrice: new Prisma.Decimal('20.00'),
      stockQuantity: new Prisma.Decimal('3.000'),
      status: 'ACTIVE',
      category: { isActive: true },
    }),
  };
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    user.role = 'CUSTOMER';
    transaction.cart.upsert.mockResolvedValue({ id: cartId });
    transaction.cart.findUnique.mockResolvedValue(cartSnapshot);
    transaction.cartItem.findUnique.mockResolvedValue(null);
    transaction.cartItem.create.mockResolvedValue(undefined);
    transaction.cartItem.deleteMany.mockResolvedValue({ count: 1 });
    prisma.cart.findUnique.mockResolvedValue(null);
    products.findForCart.mockResolvedValue({
      id: productId,
      name: 'Potato',
      unit: 'KILOGRAM',
      unitPrice: new Prisma.Decimal('20.00'),
      stockQuantity: new Prisma.Decimal('3.000'),
      status: 'ACTIVE',
      category: { isActive: true },
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(ProductsService)
      .useValue(products)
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

  it('scopes cart reads to the authenticated customer and rejects administrators', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const response = await request(app.getHttpServer())
      .get('/cart')
      .expect(200);
    expect(response.body).toEqual({
      cartId: null,
      items: [],
      itemSubtotal: '0.00',
      checkoutReady: false,
    });
    expect(prisma.cart.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: user.id } }),
    );

    user.role = 'ADMIN';
    await request(app.getHttpServer()).get('/cart').expect(403);
  });

  it('adds products without accepting client prices and uses CSRF-protected customer writes', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const csrfToken = csrfResponse.body.csrfToken as string;
    const headers = {
      Origin: 'http://localhost:5173',
      'X-CSRF-Token': csrfToken,
    };

    const response = await client
      .post('/cart/items')
      .set(headers)
      .send({ productId, quantity: '0.500' })
      .expect(201);

    expect(response.body).toMatchObject({
      cartId,
      itemSubtotal: '10.00',
      items: [
        {
          quantity: '0.500',
          product: { unitPrice: '20.00' },
        },
      ],
    });
    expect(transaction.cart.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: user.id },
        create: { userId: user.id },
      }),
    );
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    await client
      .post('/cart/items')
      .set(headers)
      .send({ productId, quantity: '0.500', unitPrice: '1.00' })
      .expect(400);
  });

  afterEach(async () => {
    await app?.close();
  });
});
