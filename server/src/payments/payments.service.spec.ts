import { ConflictException, NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PaymentsService } from './payments.service.js';

describe('PaymentsService', () => {
  const orderId = '00000000-0000-4000-8000-000000000001';
  const userId = '00000000-0000-4000-8000-000000000002';
  const paymentId = '00000000-0000-4000-8000-000000000003';
  const pendingPayment = {
    id: paymentId,
    method: 'CASH_ON_DELIVERY',
    status: 'PENDING',
    amount: new Prisma.Decimal('25.50'),
    paidAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };
  const collectedPayment = {
    ...pendingPayment,
    status: 'PAID',
    paidAt: new Date('2026-01-02T00:00:00Z'),
  };

  function makeService() {
    const transaction = {
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: orderId,
          status: 'OUT_FOR_DELIVERY',
        }),
      },
      payment: {
        findFirst: jest.fn().mockResolvedValue({
          id: paymentId,
          status: 'PENDING',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(collectedPayment),
      },
    };
    const prisma = {
      order: {
        findFirst: jest.fn().mockResolvedValue({
          id: orderId,
          orderNumber: 'BF0123456789ABCDEF0123456789AB',
        }),
        findUnique: jest.fn().mockResolvedValue({
          id: orderId,
          orderNumber: 'BF0123456789ABCDEF0123456789AB',
        }),
      },
      payment: {
        findMany: jest.fn().mockResolvedValue([pendingPayment]),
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

    return {
      prisma,
      transaction,
      service: new PaymentsService(prisma as unknown as PrismaService),
    };
  }

  it('returns payment records only after checking customer order ownership', async () => {
    const { prisma, service } = makeService();

    const result = await service.findForCustomer(userId, orderId);

    expect(prisma.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: orderId, userId } }),
    );
    expect(result).toMatchObject({
      orderId,
      payments: [{ method: 'CASH_ON_DELIVERY', amount: '25.50' }],
    });
  });

  it('does not disclose payments for orders not owned by the customer', async () => {
    const { prisma, service } = makeService();
    prisma.order.findFirst.mockResolvedValue(null);

    await expect(
      service.findForCustomer(userId, orderId),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.payment.findMany).not.toHaveBeenCalled();
  });

  it('marks pending COD as paid only after dispatch using the database timestamp', async () => {
    const { transaction, service } = makeService();

    const payment = await service.recordCodCollection(orderId);

    expect(payment).toMatchObject({
      id: paymentId,
      status: 'PAID',
      amount: '25.50',
    });
    expect(transaction.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: paymentId, status: 'PENDING' },
        data: {
          status: 'PAID',
          paidAt: expect.any(Date),
        },
      }),
    );
  });

  it('rejects COD collection before dispatch or for a non-pending payment', async () => {
    const beforeDispatch = makeService();
    beforeDispatch.transaction.order.findUnique.mockResolvedValue({
      id: orderId,
      status: 'PREPARING',
    });
    await expect(
      beforeDispatch.service.recordCodCollection(orderId),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      beforeDispatch.transaction.payment.updateMany,
    ).not.toHaveBeenCalled();

    const alreadyPaid = makeService();
    alreadyPaid.transaction.payment.findFirst.mockResolvedValue({
      id: paymentId,
      status: 'PAID',
    });
    await expect(
      alreadyPaid.service.recordCodCollection(orderId),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(alreadyPaid.transaction.payment.updateMany).not.toHaveBeenCalled();
  });

  it('marks the pending COD payment cancelled inside the order transaction', async () => {
    const { transaction, service } = makeService();

    await service.cancelPendingCod(
      transaction as unknown as Prisma.TransactionClient,
      orderId,
    );

    expect(transaction.payment.updateMany).toHaveBeenCalledWith({
      where: {
        orderId,
        method: 'CASH_ON_DELIVERY',
        status: 'PENDING',
      },
      data: { status: 'CANCELLED' },
    });
  });

  it('fails cancellation when the expected pending COD payment is missing', async () => {
    const { transaction, service } = makeService();
    transaction.payment.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.cancelPendingCod(
        transaction as unknown as Prisma.TransactionClient,
        orderId,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
