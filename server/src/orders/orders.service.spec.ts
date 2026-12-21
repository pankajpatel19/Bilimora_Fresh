import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { jest } from '@jest/globals';
import { Prisma } from '../generated/prisma/client.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type { PaymentsService } from '../payments/payments.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService', () => {
  const userId = '00000000-0000-4000-8000-000000000010';
  const addressId = '00000000-0000-4000-8000-000000000020';
  const productId = '00000000-0000-4000-8000-000000000030';
  const orderId = '00000000-0000-4000-8000-000000000040';
  const orderItemId = '00000000-0000-4000-8000-000000000050';
  const idempotencyKey = '00000000-0000-4000-8000-000000000060';
  const requestHash = createHash('sha256')
    .update(
      JSON.stringify({
        addressId,
        customerNote: null,
      }),
    )
    .digest('hex');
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
  const product = {
    id: productId,
    name: 'Potato',
    unit: 'KILOGRAM',
    unitPrice: new Prisma.Decimal('20.00'),
    stockQuantity: new Prisma.Decimal('3.000'),
    status: 'ACTIVE',
    category: { isActive: true },
  };

  function makeOrder(status = 'PENDING') {
    return {
      id: orderId,
      orderNumber: 'BF0123456789ABCDEF0123456789AB',
      status,
      itemSubtotal: new Prisma.Decimal('10.00'),
      total: new Prisma.Decimal('10.00'),
      customerNote: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      items: [
        {
          id: orderItemId,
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
        ...address,
        deliveryCharge: new Prisma.Decimal('0.00'),
        scheduledAt: null,
        deliveredAt: null,
      },
      user: {
        id: userId,
        name: 'Customer',
        phone: '+919876543210',
      },
    };
  }

  function makeService() {
    let orderRecord = makeOrder();
    const transaction = {
      order: {
        findUnique: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest
          .fn()
          .mockImplementation(async () => orderRecord),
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
        create: jest.fn().mockImplementation(async (args) => {
          orderRecord = {
            ...orderRecord,
            idempotencyKey: args.data.idempotencyKey,
            requestHash: args.data.requestHash,
          };
          return orderRecord;
        }),
        updateMany: jest.fn().mockImplementation(async (args) => {
          orderRecord = { ...orderRecord, status: args.data.status };
          return { count: 1 };
        }),
      },
      address: {
        findFirst: jest.fn().mockResolvedValue(address),
      },
      cart: {
        findUnique: jest.fn().mockResolvedValue({
          id: '00000000-0000-4000-8000-000000000080',
          items: [
            {
              productId,
              quantity: new Prisma.Decimal('0.500'),
              product,
            },
          ],
        }),
      },
      cartItem: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      delivery: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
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
        findUniqueOrThrow: jest.fn().mockResolvedValue(orderRecord),
        findMany: jest.fn().mockResolvedValue([orderRecord]),
        findFirst: jest.fn().mockResolvedValue(orderRecord),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const inventory = {
      reserveStock: jest.fn().mockResolvedValue(undefined),
      restoreStock: jest.fn().mockResolvedValue(undefined),
    };
    const payments = {
      cancelPendingCod: jest.fn().mockResolvedValue(undefined),
    };

    return {
      prisma,
      transaction,
      inventory,
      payments,
      service: new OrdersService(
        prisma as unknown as PrismaService,
        inventory as unknown as InventoryService,
        payments as unknown as PaymentsService,
      ),
      setOrderRecord: (order: ReturnType<typeof makeOrder>) => {
        orderRecord = order;
        prisma.order.findUniqueOrThrow.mockResolvedValue(order);
      },
    };
  }

  it('creates COD orders with current snapshots, address copy, stock reservation, and cart clear', async () => {
    const { transaction, inventory, service } = makeService();

    const order = await service.createOrder(userId, idempotencyKey, {
      addressId,
    });

    expect(order).toMatchObject({
      status: 'PENDING',
      itemSubtotal: '10.00',
      total: '10.00',
      items: [
        {
          productName: 'Potato',
          unit: 'KILOGRAM',
          quantity: '0.500',
          unitPrice: '20.00',
          lineTotal: '10.00',
        },
      ],
      payments: [{ method: 'CASH_ON_DELIVERY', amount: '10.00' }],
      delivery: {
        status: 'PENDING',
        postalCode: '396321',
        deliveryCharge: '0.00',
      },
    });
    const createCall = transaction.order.create.mock.calls[0]?.[0];
    expect(createCall.data.orderNumber).toMatch(/^BF[A-F0-9]{30}$/);
    expect(createCall.data.idempotencyKey).toBe(idempotencyKey);
    expect(createCall.data.requestHash).toBe(requestHash);
    expect(createCall.data.items.create[0]).toMatchObject({
      productId,
      productName: 'Potato',
      unit: 'KILOGRAM',
      quantity: new Prisma.Decimal('0.500'),
      unitPrice: new Prisma.Decimal('20.00'),
      lineTotal: new Prisma.Decimal('10.00'),
    });
    expect(inventory.reserveStock).toHaveBeenCalledWith(expect.anything(), {
      productId,
      quantity: new Prisma.Decimal('0.500'),
    });
    expect(transaction.cartItem.deleteMany).toHaveBeenCalledWith({
      where: { cartId: '00000000-0000-4000-8000-000000000080' },
    });
  });

  it('returns the original order when the same checkout key is retried', async () => {
    const { transaction, inventory, service } = makeService();
    transaction.order.findUnique.mockResolvedValue({
      id: orderId,
      requestHash,
    });

    const order = await service.createOrder(userId, idempotencyKey, {
      addressId,
    });

    expect(order.id).toBe(orderId);
    expect(transaction.order.create).not.toHaveBeenCalled();
    expect(inventory.reserveStock).not.toHaveBeenCalled();
    expect(transaction.cartItem.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects reusing a checkout key with a different request', async () => {
    const { transaction, service } = makeService();
    transaction.order.findUnique.mockResolvedValue({
      id: orderId,
      requestHash: 'different-hash',
    });

    await expect(
      service.createOrder(userId, idempotencyKey, {
        addressId,
        customerNote: 'Leave at the gate.',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('fails checkout for an address not owned by the customer', async () => {
    const { transaction, inventory, service } = makeService();
    transaction.address.findFirst.mockResolvedValue(null);

    await expect(
      service.createOrder(userId, idempotencyKey, { addressId }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(inventory.reserveStock).not.toHaveBeenCalled();
    expect(transaction.order.create).not.toHaveBeenCalled();
  });

  it('rejects an empty cart and unavailable products without creating an order', async () => {
    const empty = makeService();
    empty.transaction.cart.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000080',
      items: [],
    });
    await expect(
      empty.service.createOrder(userId, idempotencyKey, { addressId }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const unavailable = makeService();
    unavailable.transaction.cart.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000080',
      items: [
        {
          productId,
          quantity: new Prisma.Decimal('0.5'),
          product: { ...product, status: 'UNAVAILABLE' },
        },
      ],
    });
    await expect(
      unavailable.service.createOrder(userId, idempotencyKey, { addressId }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(unavailable.transaction.order.create).not.toHaveBeenCalled();
  });

  it('does not create or clear a cart if stock reservation fails', async () => {
    const { transaction, inventory, service } = makeService();
    inventory.reserveStock.mockRejectedValue(
      new ConflictException('Insufficient stock.'),
    );

    await expect(
      service.createOrder(userId, idempotencyKey, { addressId }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.order.create).not.toHaveBeenCalled();
    expect(transaction.cartItem.deleteMany).not.toHaveBeenCalled();
  });

  it('lists and reads only orders owned by the authenticated customer', async () => {
    const { prisma, service } = makeService();

    await service.listForCustomer(userId, { page: 1, pageSize: 20 });
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId } }),
    );

    await service.findForCustomer(userId, orderId);
    expect(prisma.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: orderId, userId } }),
    );
  });

  it('does not disclose orders that are not owned by the customer', async () => {
    const { prisma, service } = makeService();
    prisma.order.findFirst.mockResolvedValue(null);

    await expect(
      service.findForCustomer(userId, orderId),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: orderId, userId },
      }),
    );
  });

  it('restores reserved quantities atomically when customer cancellation is eligible', async () => {
    const { transaction, inventory, payments, service } = makeService();

    const order = await service.cancelForCustomer(userId, orderId);

    expect(order.status).toBe('CANCELLED');
    expect(transaction.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: orderId, userId },
      }),
    );
    expect(inventory.restoreStock).toHaveBeenCalledWith(
      expect.anything(),
      { productId, quantity: new Prisma.Decimal('0.500') },
      'KILOGRAM',
    );
    expect(transaction.delivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          orderId,
          status: { in: ['PENDING', 'ASSIGNED', 'FAILED'] },
        },
        data: { status: 'CANCELLED' },
      }),
    );
    expect(payments.cancelPendingCod).toHaveBeenCalledWith(
      expect.anything(),
      orderId,
    );
  });

  it('rejects cancellation after dispatch and does not restore stock', async () => {
    const { transaction, inventory, service } = makeService();
    transaction.order.findFirst.mockResolvedValue({
      id: orderId,
      status: 'OUT_FOR_DELIVERY',
      items: [
        {
          productId,
          quantity: new Prisma.Decimal('0.500'),
          unit: 'KILOGRAM',
        },
      ],
    });

    await expect(
      service.cancelForCustomer(userId, orderId),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(inventory.restoreStock).not.toHaveBeenCalled();
    expect(transaction.order.updateMany).not.toHaveBeenCalled();
  });

  it('prevents invalid admin transitions and handles concurrent state changes', async () => {
    const invalid = makeService();
    await expect(
      invalid.service.updateStatus(orderId, { status: 'DELIVERED' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(invalid.transaction.order.updateMany).not.toHaveBeenCalled();

    const raced = makeService();
    raced.transaction.order.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      raced.service.updateStatus(orderId, { status: 'CONFIRMED' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not dispatch an order before its delivery is assigned', async () => {
    const { transaction, service } = makeService();
    transaction.order.findFirst.mockResolvedValue({
      id: orderId,
      status: 'PREPARING',
      items: [],
    });
    transaction.delivery.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.updateStatus(orderId, { status: 'OUT_FOR_DELIVERY' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.order.updateMany).not.toHaveBeenCalled();
  });
});
