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

describe('CategoriesController (e2e)', () => {
  const user: AuthenticatedUser = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const category = {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'Leafy Greens',
    slug: 'leafy-greens',
    description: 'Fresh greens.',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
  const prisma = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    category: {
      findMany: jest.fn().mockResolvedValue([category]),
      findFirst: jest.fn().mockResolvedValue(category),
      create: jest.fn().mockResolvedValue(category),
      update: jest.fn().mockResolvedValue(category),
    },
  };
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    user.role = 'CUSTOMER';
    prisma.category.findMany.mockResolvedValue([category]);
    prisma.category.findFirst.mockResolvedValue(category);
    prisma.category.create.mockResolvedValue(category);
    prisma.category.update.mockResolvedValue(category);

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

  it('lists active categories publicly and restricts the complete list to admins', async () => {
    if (!app) {
      throw new Error('Application was not initialized.');
    }

    const publicResponse = await request(app.getHttpServer())
      .get('/categories')
      .expect(200);
    expect(publicResponse.body).toEqual([
      expect.objectContaining({ id: category.id }),
    ]);
    expect(prisma.category.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true } }),
    );

    await request(app.getHttpServer()).get('/categories/admin').expect(403);

    user.role = 'ADMIN';
    const adminResponse = await request(app.getHttpServer())
      .get('/categories/admin')
      .expect(200);
    expect(adminResponse.body).toEqual([
      expect.objectContaining({ id: category.id }),
    ]);
    expect(prisma.category.findMany).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ where: { isActive: true } }),
    );
  });

  it('allows admins to create and deactivate categories with CSRF protection', async () => {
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
      .post('/categories')
      .set(headers)
      .send({ name: 'Leafy Greens', slug: 'leafy-greens' })
      .expect(201);
    expect(prisma.category.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { name: 'Leafy Greens', slug: 'leafy-greens' },
      }),
    );

    prisma.category.update.mockResolvedValue({
      ...category,
      isActive: false,
    });
    await client
      .patch(`/categories/${category.id}`)
      .set(headers)
      .send({ isActive: false })
      .expect(200);
    expect(prisma.category.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: category.id },
        data: { isActive: false },
      }),
    );
  });

  afterEach(async () => {
    await app?.close();
  });
});
