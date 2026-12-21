import { INestApplication, ExecutionContext } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import type { AuthenticatedUser } from '../src/auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('AdminController (e2e)', () => {
  const user: AuthenticatedUser = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const customer = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Bilimora Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
  const prisma = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    user: {
      groupBy: jest
        .fn()
        .mockResolvedValue([{ isActive: true, _count: { _all: 1 } }]),
      findMany: jest.fn().mockResolvedValue([customer]),
      count: jest.fn().mockResolvedValue(1),
      findFirst: jest.fn().mockResolvedValue({
        ...customer,
        addresses: [],
        _count: { orders: 1 },
      }),
    },
    product: {
      groupBy: jest.fn().mockResolvedValue([]),
    },
    category: {
      groupBy: jest.fn().mockResolvedValue([]),
    },
    order: {
      groupBy: jest.fn().mockResolvedValue([]),
    },
    delivery: {
      groupBy: jest.fn().mockResolvedValue([]),
    },
    payment: {
      aggregate: jest.fn().mockResolvedValue({
        _count: { _all: 0 },
        _sum: { amount: null },
      }),
    },
  };
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    user.role = 'CUSTOMER';
    prisma.user.groupBy.mockResolvedValue([
      { isActive: true, _count: { _all: 1 } },
    ]);
    prisma.user.findMany.mockResolvedValue([customer]);
    prisma.user.count.mockResolvedValue(1);
    prisma.user.findFirst.mockResolvedValue({
      ...customer,
      addresses: [],
      _count: { orders: 1 },
    });
    prisma.product.groupBy.mockResolvedValue([]);
    prisma.category.groupBy.mockResolvedValue([]);
    prisma.order.groupBy.mockResolvedValue([]);
    prisma.delivery.groupBy.mockResolvedValue([]);
    prisma.payment.aggregate.mockResolvedValue({
      _count: { _all: 0 },
      _sum: { amount: null },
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

  it('protects dashboard and customer data from non-admin users', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    await request(app.getHttpServer()).get('/admin/dashboard').expect(403);
    await request(app.getHttpServer()).get('/admin/customers').expect(403);
  });

  it('provides dashboard metrics and paginated customer search to admins', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    user.role = 'ADMIN';

    const dashboard = await request(app.getHttpServer())
      .get('/admin/dashboard')
      .expect(200);
    expect(dashboard.body).toMatchObject({
      customers: { total: 1, active: 1, inactive: 0 },
      products: { active: 0, unavailable: 0, archived: 0 },
      payments: { pendingCodCount: 0, pendingCodAmount: '0.00' },
    });

    const customers = await request(app.getHttpServer())
      .get('/admin/customers?q=bilimora&page=1&pageSize=10')
      .expect(200);
    expect(customers.body).toMatchObject({
      items: [{ id: customer.id, name: customer.name }],
      pagination: { page: 1, pageSize: 10, total: 1 },
    });
    expect(customers.body.items[0]).not.toHaveProperty('passwordHash');
  });

  it('returns customer profile and saved addresses without credential data', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    user.role = 'ADMIN';
    const response = await request(app.getHttpServer())
      .get(`/admin/customers/${customer.id}`)
      .expect(200);

    expect(response.body).toMatchObject({
      id: customer.id,
      _count: { orders: 1 },
      addresses: [],
    });
    expect(response.body).not.toHaveProperty('passwordHash');
  });

  afterEach(async () => {
    await app?.close();
  });
});
