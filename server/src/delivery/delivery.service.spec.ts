import { ConflictException, NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { Prisma } from '../generated/prisma/client.js';
import type { OrdersService } from '../orders/orders.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DeliveryService } from './delivery.service.js';

describe('DeliveryService', () => {
  const orderId = '00000000-0000-4000-8000-000000000001';
  const deliveryId = '00000000-0000-4000-8000-000000000002';
  const userId = '00000000-0000-4000-8000-000000000003';
  const deliveryRecord = {
    id: deliveryId,
    orderId,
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
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    order: {
      orderNumber: 'BF0123456789ABCDEF0123456789AB',
      status: 'CONFIRMED',
      user: {
        id: userId,
        name: 'Customer',
        phone: '+919876543210',
      },
    },
  };

  function makeTransaction(status = 'PENDING', orderStatus = 'CONFIRMED') {
    return {
      delivery: {
        findUnique: jest.fn().mockResolvedValue({
          id: deliveryId,
          status,
          order: { status: orderStatus },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          ...deliveryRecord,
          status: 'ASSIGNED',
        }),
      },
    };
  }

  function makeService() {
    const transaction = makeTransaction();
    const prisma = {
      delivery: {
        findMany: jest.fn().mockResolvedValue([deliveryRecord]),
        count: jest.fn().mockResolvedValue(1),
        findUnique: jest.fn().mockResolvedValue(deliveryRecord),
        findFirst: jest.fn().mockResolvedValue(deliveryRecord),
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
    const orders = {
      updateStatus: jest.fn().mockResolvedValue({ id: orderId }),
    };

    return {
      prisma,
      transaction,
      orders,
      service: new DeliveryService(
        prisma as unknown as PrismaService,
        orders as unknown as OrdersService,
      ),
    };
  }

  it('lists deliveries with pagination and optional status filtering', async () => {
    const { prisma, service } = makeService();

    const result = await service.listForAdmin({
      page: 1,
      pageSize: 20,
      status: 'PENDING',
    });

    expect(result).toMatchObject({
      items: [{ id: deliveryId, deliveryCharge: '0.00' }],
      pagination: { total: 1, totalPages: 1 },
    });
    expect(prisma.delivery.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PENDING' },
      }),
    );
  });

  it('scopes customer delivery reads through order ownership', async () => {
    const { prisma, service } = makeService();

    await service.findForCustomer(userId, orderId);

    expect(prisma.delivery.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { orderId, order: { is: { userId } } },
      }),
    );

    prisma.delivery.findFirst.mockResolvedValue(null);
    await expect(
      service.findForCustomer(userId, orderId),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('assigns a confirmed order using a conditional status update', async () => {
    const { transaction, service } = makeService();

    const result = await service.updateStatus(orderId, {
      status: 'ASSIGNED',
    });

    expect(result.status).toBe('ASSIGNED');
    expect(transaction.delivery.updateMany).toHaveBeenCalledWith({
      where: { id: deliveryId, status: 'PENDING' },
      data: { status: 'ASSIGNED' },
    });
  });

  it('allows a failed delivery to be assigned again for retry', async () => {
    const { prisma, transaction, service } = makeService();
    prisma.delivery.findUnique.mockResolvedValue({
      id: deliveryId,
      status: 'FAILED',
      order: { status: 'OUT_FOR_DELIVERY' },
    });
    transaction.delivery.findUnique.mockResolvedValue({
      id: deliveryId,
      status: 'FAILED',
      order: { status: 'OUT_FOR_DELIVERY' },
    });

    await service.updateStatus(orderId, { status: 'ASSIGNED' });

    expect(transaction.delivery.updateMany).toHaveBeenCalledWith({
      where: { id: deliveryId, status: 'FAILED' },
      data: { status: 'ASSIGNED' },
    });
  });

  it('requires assignment before dispatch and delegates order/delivery transition together', async () => {
    const { orders, prisma, service } = makeService();
    prisma.delivery.findUnique.mockResolvedValue({
      ...deliveryRecord,
      status: 'ASSIGNED',
      order: { ...deliveryRecord.order, status: 'PREPARING' },
    });

    await service.updateStatus(orderId, { status: 'OUT_FOR_DELIVERY' });

    expect(orders.updateStatus).toHaveBeenCalledWith(orderId, {
      status: 'OUT_FOR_DELIVERY',
    });
  });

  it('synchronizes delivery completion through the order state machine', async () => {
    const { orders, prisma, service } = makeService();
    prisma.delivery.findUnique.mockResolvedValue({
      ...deliveryRecord,
      status: 'OUT_FOR_DELIVERY',
      order: { ...deliveryRecord.order, status: 'OUT_FOR_DELIVERY' },
    });

    await service.updateStatus(orderId, { status: 'DELIVERED' });

    expect(orders.updateStatus).toHaveBeenCalledWith(orderId, {
      status: 'DELIVERED',
    });
  });

  it('rejects invalid transitions, impossible assignment, and concurrent updates', async () => {
    const invalid = makeService();
    await expect(
      invalid.service.updateStatus(orderId, { status: 'DELIVERED' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(invalid.orders.updateStatus).not.toHaveBeenCalled();

    const notConfirmed = makeService();
    notConfirmed.prisma.delivery.findUnique.mockResolvedValue({
      id: deliveryId,
      status: 'PENDING',
      order: { status: 'PENDING' },
    });
    notConfirmed.transaction.delivery.findUnique.mockResolvedValue({
      id: deliveryId,
      status: 'PENDING',
      order: { status: 'PENDING' },
    });
    await expect(
      notConfirmed.service.updateStatus(orderId, { status: 'ASSIGNED' }),
    ).rejects.toBeInstanceOf(ConflictException);

    const raced = makeService();
    raced.transaction.delivery.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      raced.service.updateStatus(orderId, { status: 'ASSIGNED' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
