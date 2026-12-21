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

describe('InventoryController (e2e)', () => {
  const user: AuthenticatedUser = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const product = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Potato',
    unit: 'KILOGRAM',
    stockQuantity: new Prisma.Decimal('10.000'),
    status: 'ACTIVE',
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
  const prisma = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    product: {
      findUnique: jest.fn().mockResolvedValue(product),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    user.role = 'CUSTOMER';
    prisma.product.findUnique.mockResolvedValue(product);
    prisma.product.updateMany.mockResolvedValue({ count: 1 });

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

  it('protects stock reads and updates with the admin role and CSRF validation', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    await request(app.getHttpServer())
      .get(`/inventory/products/${product.id}`)
      .expect(403);

    user.role = 'ADMIN';
    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const csrfToken = csrfResponse.body.csrfToken as string;
    const headers = {
      Origin: 'http://localhost:5173',
      'X-CSRF-Token': csrfToken,
    };

    const response = await client
      .patch(`/inventory/products/${product.id}/adjustment`)
      .set(headers)
      .send({ delta: '-2.500' })
      .expect(200);

    expect(response.body).toMatchObject({
      id: product.id,
      unit: 'KILOGRAM',
    });
    expect(prisma.product.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: product.id,
          stockQuantity: { gte: expect.any(Prisma.Decimal) },
        },
      }),
    );
  });

  afterEach(async () => {
    await app?.close();
  });
});
