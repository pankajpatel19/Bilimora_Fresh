import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { InventoryService } from './inventory.service.js';

describe('InventoryService', () => {
  const productId = '00000000-0000-4000-8000-000000000001';
  const product = {
    id: productId,
    name: 'Potato',
    unit: 'KILOGRAM',
    stockQuantity: new Prisma.Decimal('10.000'),
    status: 'ACTIVE',
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  function makeService() {
    const prisma = {
      product: {
        findUnique: jest.fn().mockResolvedValue(product),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    return {
      prisma,
      service: new InventoryService(prisma as unknown as PrismaService),
    };
  }

  function makeTransaction(unit = 'KILOGRAM', status = 'ACTIVE') {
    return {
      product: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: productId, unit, status }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
  }

  function asTransaction(transaction: ReturnType<typeof makeTransaction>) {
    return transaction as unknown as Prisma.TransactionClient;
  }

  it('returns only inventory-relevant product fields', async () => {
    const { prisma, service } = makeService();

    await service.getStock(productId);

    expect(prisma.product.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: productId },
        select: expect.objectContaining({
          stockQuantity: true,
          unit: true,
        }),
      }),
    );
  });

  it('applies positive adjustments with an atomic upper-bound condition', async () => {
    const { prisma, service } = makeService();

    await service.adjustStock(productId, '2.500');

    const updateCall = prisma.product.updateMany.mock.calls[0]?.[0];
    expect(updateCall.data.stockQuantity.increment.toString()).toBe('2.5');
    expect(updateCall.where.stockQuantity.lte.toString()).toBe(
      '999999997.499',
    );
  });

  it('uses an atomic lower-bound condition to prevent negative stock', async () => {
    const { prisma, service } = makeService();

    await service.adjustStock(productId, '-4.250');

    const updateCall = prisma.product.updateMany.mock.calls[0]?.[0];
    expect(updateCall.where.stockQuantity.gte.toString()).toBe('4.25');
    expect(updateCall.data.stockQuantity.increment.toString()).toBe('-4.25');
  });

  it('reports insufficient stock when a concurrent adjustment wins the race', async () => {
    const { prisma, service } = makeService();
    prisma.product.updateMany.mockResolvedValue({ count: 0 });
    prisma.product.findUnique
      .mockResolvedValueOnce({ id: productId, unit: 'KILOGRAM' })
      .mockResolvedValueOnce({ id: productId });

    await expect(
      service.adjustStock(productId, '-8'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects fractional adjustments for pieces and bunches', async () => {
    const { prisma, service } = makeService();
    prisma.product.findUnique.mockResolvedValue({
      id: productId,
      unit: 'BUNCH',
    });

    await expect(
      service.adjustStock(productId, '1.500'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });

  it('reserves stock atomically only for active products in active categories', async () => {
    const transaction = makeTransaction();
    const service = new InventoryService({} as unknown as PrismaService);

    await service.reserveStock(asTransaction(transaction), {
      productId,
      quantity: new Prisma.Decimal('2.250'),
    });

    expect(transaction.product.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: productId,
          status: 'ACTIVE',
          category: { is: { isActive: true } },
          stockQuantity: { gte: expect.any(Prisma.Decimal) },
        },
        data: { stockQuantity: { decrement: expect.any(Prisma.Decimal) } },
      }),
    );
  });

  it('rejects an unavailable product or an insufficient reservation', async () => {
    const unavailableTransaction = makeTransaction('KILOGRAM', 'UNAVAILABLE');
    const service = new InventoryService({} as unknown as PrismaService);

    await expect(
      service.reserveStock(asTransaction(unavailableTransaction), {
        productId,
        quantity: new Prisma.Decimal('1'),
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    const insufficientTransaction = makeTransaction();
    insufficientTransaction.product.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.reserveStock(asTransaction(insufficientTransaction), {
        productId,
        quantity: new Prisma.Decimal('20'),
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('restores cancelled order quantities with an atomic stock ceiling', async () => {
    const transaction = makeTransaction();
    const service = new InventoryService({} as unknown as PrismaService);

    await service.restoreStock(
      asTransaction(transaction),
      { productId, quantity: new Prisma.Decimal('2.500') },
      'KILOGRAM',
    );

    const updateCall = transaction.product.updateMany.mock.calls[0]?.[0];
    expect(updateCall.where.stockQuantity.lte.toString()).toBe(
      '999999997.499',
    );
    expect(updateCall.data.stockQuantity.increment.toString()).toBe('2.5');
  });

  it('does not restore when a product unit differs from the order snapshot', async () => {
    const transaction = makeTransaction('PIECE');
    const service = new InventoryService({} as unknown as PrismaService);

    await expect(
      service.restoreStock(
        asTransaction(transaction),
        { productId, quantity: new Prisma.Decimal('2') },
        'KILOGRAM',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.product.updateMany).not.toHaveBeenCalled();
  });

  it('returns not found when adjusting an unknown product', async () => {
    const { prisma, service } = makeService();
    prisma.product.findUnique.mockResolvedValue(null);

    await expect(
      service.adjustStock(productId, '1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });
});
