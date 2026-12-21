import { ConflictException, NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { PrismaService } from '../prisma/prisma.service.js';
import { CategoriesService } from './categories.service.js';

describe('CategoriesService', () => {
  const category = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Leafy Greens',
    slug: 'leafy-greens',
    description: 'Fresh greens.',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  const makeService = () => {
    const prisma = {
      category: {
        findMany: jest.fn().mockResolvedValue([category]),
        findFirst: jest.fn().mockResolvedValue(category),
        create: jest.fn().mockResolvedValue(category),
        update: jest.fn().mockResolvedValue(category),
      },
    };

    return {
      prisma,
      service: new CategoriesService(prisma as unknown as PrismaService),
    };
  };

  it('returns only active categories to public listing', async () => {
    const { prisma, service } = makeService();

    await expect(service.listActive()).resolves.toEqual([category]);
    expect(prisma.category.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isActive: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    );
  });

  it('returns not found for missing or inactive public category lookups', async () => {
    const { prisma, service } = makeService();
    prisma.category.findFirst.mockResolvedValue(null);

    await expect(service.findActiveById(category.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.category.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: category.id, isActive: true },
      }),
    );
  });

  it('maps duplicate slugs to a conflict for category creation', async () => {
    const { prisma, service } = makeService();
    prisma.category.create.mockRejectedValue(
      Object.assign(new Error('Unique constraint.'), { code: 'P2002' }),
    );

    await expect(
      service.create({ name: 'Leafy Greens', slug: 'leafy-greens' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('deactivates without deleting or changing product references', async () => {
    const { prisma, service } = makeService();

    await service.update(category.id, { isActive: false });

    expect(prisma.category.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: category.id },
        data: { isActive: false },
      }),
    );
  });

  it('maps duplicate slug and missing category update errors explicitly', async () => {
    const { prisma, service } = makeService();
    prisma.category.update.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint.'), { code: 'P2002' }),
    );

    await expect(
      service.update(category.id, { slug: 'root-vegetables' }),
    ).rejects.toBeInstanceOf(ConflictException);

    prisma.category.update.mockRejectedValueOnce(
      Object.assign(new Error('Record not found.'), { code: 'P2025' }),
    );
    await expect(
      service.update(category.id, { name: 'Vegetables' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
