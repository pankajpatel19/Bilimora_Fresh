import { INestApplication, ExecutionContext } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import type { AuthenticatedUser } from '../src/auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard.js';
import { AppModule } from '../src/app.module.js';
import { CloudinaryService } from '../src/products/cloudinary.service.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('ProductsController (e2e)', () => {
  const user: AuthenticatedUser = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const category = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Vegetables',
    slug: 'vegetables',
    isActive: true,
  };
  const product = {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'Fresh spinach',
    description: null,
    categoryId: category.id,
    unit: 'BUNCH',
    unitPrice: new Prisma.Decimal('18.50'),
    stockQuantity: new Prisma.Decimal('0'),
    status: 'ACTIVE',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    category,
    images: [],
  };
  const prisma = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    category: {
      findFirst: jest.fn().mockResolvedValue(category),
    },
    product: {
      findMany: jest.fn().mockResolvedValue([product]),
      count: jest.fn().mockResolvedValue(1),
      findFirst: jest.fn().mockResolvedValue(product),
      findUnique: jest.fn().mockResolvedValue(product),
      create: jest.fn().mockResolvedValue(product),
      update: jest.fn().mockResolvedValue(product),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    productImage: {
      create: jest.fn(),
      update: jest.fn(),
      findFirst: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  const cloudinary = {
    createUploadSignature: jest.fn().mockReturnValue({
      uploadUrl: 'https://api.cloudinary.com/v1_1/test-cloud/image/upload',
      api_key: 'test-api-key',
      params: { timestamp: 1, public_id: 'products/test', overwrite: false },
      signature: 'signed',
    }),
    getImageResource: jest.fn(),
    deleteImage: jest.fn(),
  };
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    user.role = 'CUSTOMER';
    prisma.category.findFirst.mockResolvedValue(category);
    prisma.product.findMany.mockResolvedValue([product]);
    prisma.product.count.mockResolvedValue(1);
    prisma.product.findUnique.mockResolvedValue(product);
    prisma.product.create.mockResolvedValue(product);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(CloudinaryService)
      .useValue(cloudinary)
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

  it('lists catalog items publicly without exposing stock and protects admin listings', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const response = await request(app.getHttpServer())
      .get('/products?page=1&pageSize=10')
      .expect(200);
    expect(response.body.items[0]).toMatchObject({
      id: product.id,
      available: false,
    });
    expect(response.body.items[0]).not.toHaveProperty('stockQuantity');
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ['ACTIVE', 'UNAVAILABLE'] },
          category: { is: { isActive: true } },
        },
      }),
    );

    await request(app.getHttpServer()).get('/products/admin').expect(403);
  });

  it('lets admins create zero-stock products and request signed upload parameters with CSRF protection', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    user.role = 'ADMIN';
    const client = request.agent(app.getHttpServer());
    const csrfResponse = await client.get('/auth/csrf').expect(200);
    const csrfToken = csrfResponse.body.csrfToken as string;
    const headers = {
      Origin: 'http://localhost:5173',
      'X-CSRF-Token': csrfToken,
    };

    await client
      .post('/products')
      .set(headers)
      .send({
        name: 'Fresh spinach',
        categoryId: category.id,
        unit: 'BUNCH',
        unitPrice: '18.50',
      })
      .expect(201);
    expect(prisma.product.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stockQuantity: expect.any(Prisma.Decimal),
          status: 'ACTIVE',
        }),
      }),
    );

    const signatureResponse = await client
      .post(`/products/${product.id}/images/upload-signature`)
      .set(headers)
      .expect(201);
    expect(signatureResponse.body).toMatchObject({
      uploadUrl: expect.stringContaining('/image/upload'),
      api_key: 'test-api-key',
    });
    expect(cloudinary.createUploadSignature).toHaveBeenCalledWith(product.id);
  });

  afterEach(async () => {
    await app?.close();
  });
});
