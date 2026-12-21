import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { Prisma } from '../generated/prisma/client.js';
import type { CategoriesService } from '../categories/categories.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CloudinaryService,
  type CloudinaryImageResource,
} from './cloudinary.service.js';
import { ProductsService } from './products.service.js';

describe('ProductsService', () => {
  const category = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Vegetables',
    slug: 'vegetables',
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
  const imageResource: CloudinaryImageResource = {
    publicId:
      'products/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003',
    secureUrl:
      'https://res.cloudinary.com/test-cloud/image/upload/product-image.webp',
    resourceType: 'image',
    format: 'webp',
    bytes: 1024,
  };

  function makeService() {
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([product]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(product),
        findUnique: jest.fn().mockResolvedValue(product),
        create: jest.fn().mockResolvedValue(product),
        update: jest.fn().mockResolvedValue(product),
      },
      productImage: {
        create: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000004',
          url: imageResource.secureUrl,
          altText: null,
          sortOrder: 0,
        }),
        update: jest.fn(),
        findFirst: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000004',
          publicId: imageResource.publicId,
        }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const categories = {
      findActiveById: jest.fn().mockResolvedValue(category),
    };
    const cloudinary = {
      createUploadSignature: jest.fn().mockReturnValue({ signature: 'signed' }),
      getImageResource: jest.fn().mockResolvedValue(imageResource),
      deleteImage: jest.fn().mockResolvedValue(undefined),
    };

    return {
      prisma,
      categories,
      cloudinary,
      service: new ProductsService(
        prisma as unknown as PrismaService,
        categories as unknown as CategoriesService,
        cloudinary as unknown as CloudinaryService,
      ),
    };
  }

  it('hides stock publicly and includes only sellable catalog states', async () => {
    const { prisma, service } = makeService();

    const result = await service.listPublic({
      page: 1,
      pageSize: 20,
      sortBy: 'name',
      sortOrder: 'asc',
    });

    expect(result.items[0]).toMatchObject({
      id: product.id,
      available: false,
    });
    expect(result.items[0]).not.toHaveProperty('stockQuantity');
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ['ACTIVE', 'UNAVAILABLE'] },
          category: { is: { isActive: true } },
        },
      }),
    );
  });

  it('creates products with backend-owned zero stock and exact decimal price', async () => {
    const { prisma, categories, service } = makeService();

    await service.create({
      name: 'Fresh spinach',
      categoryId: category.id,
      unit: 'BUNCH',
      unitPrice: '18.50',
    });

    expect(categories.findActiveById).toHaveBeenCalledWith(category.id);
    const createCall = prisma.product.create.mock.calls[0]?.[0];
    expect(createCall.data.stockQuantity.toString()).toBe('0');
    expect(createCall.data.unitPrice.toString()).toBe('18.5');
    expect(createCall.data.status).toBe('ACTIVE');
  });

  it('does not reactivate a product whose category is inactive', async () => {
    const { prisma, categories, service } = makeService();
    categories.findActiveById.mockRejectedValue(
      new NotFoundException('Category not found.'),
    );

    await expect(
      service.update(product.id, { status: 'ACTIVE' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.product.update).not.toHaveBeenCalled();
  });

  it('verifies product-scoped uploads and removes unsupported files', async () => {
    const { cloudinary, service } = makeService();
    const invalidResource = { ...imageResource, format: 'gif' };
    cloudinary.getImageResource.mockResolvedValue(
      invalidResource as CloudinaryImageResource,
    );

    await expect(
      service.addImage(product.id, {
        publicId: imageResource.publicId,
        sortOrder: 0,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(cloudinary.deleteImage).toHaveBeenCalledWith(
      imageResource.publicId,
    );

    await expect(
      service.addImage(product.id, {
        publicId:
          'products/00000000-0000-4000-8000-000000000099/00000000-0000-4000-8000-000000000003',
        sortOrder: 0,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('stores the verified Cloudinary URL and publicId instead of client URLs', async () => {
    const { prisma, service } = makeService();

    await service.addImage(product.id, {
      publicId: imageResource.publicId,
      altText: 'Fresh spinach bunch',
      sortOrder: 0,
    });

    expect(prisma.productImage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          productId: product.id,
          publicId: imageResource.publicId,
          url: imageResource.secureUrl,
          altText: 'Fresh spinach bunch',
          sortOrder: 0,
        },
      }),
    );
  });

  it('deletes Cloudinary assets before their database records', async () => {
    const { prisma, cloudinary, service } = makeService();

    await service.removeImage(
      product.id,
      '00000000-0000-4000-8000-000000000004',
    );

    expect(cloudinary.deleteImage.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.productImage.deleteMany.mock.invocationCallOrder[0],
    );
  });

  it('rejects deleting a legacy image without a Cloudinary public ID', async () => {
    const { prisma, service } = makeService();
    prisma.productImage.findFirst.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000004',
      publicId: null,
    });

    await expect(
      service.removeImage(
        product.id,
        '00000000-0000-4000-8000-000000000004',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.productImage.deleteMany).not.toHaveBeenCalled();
  });
});
