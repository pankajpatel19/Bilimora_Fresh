import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const paymentSelect = {
  id: true,
  method: true,
  status: true,
  amount: true,
  paidAt: true,
  createdAt: true,
} satisfies Prisma.PaymentSelect;

type PaymentRecord = Prisma.PaymentGetPayload<{
  select: typeof paymentSelect;
}>;

@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}

  async findForCustomer(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      select: { id: true, orderNumber: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found.');
    }

    const payments = await this.prisma.payment.findMany({
      where: { orderId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: paymentSelect,
    });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      payments: payments.map(toPaymentResponse),
    };
  }

  async findForAdmin(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, orderNumber: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found.');
    }

    const payments = await this.prisma.payment.findMany({
      where: { orderId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: paymentSelect,
    });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      payments: payments.map(toPaymentResponse),
    };
  }

  async recordCodCollection(orderId: string) {
    try {
      const payment = await this.prisma.$transaction(
        async (transaction) => {
          const order = await transaction.order.findUnique({
            where: { id: orderId },
            select: { id: true, status: true },
          });
          if (!order) {
            throw new NotFoundException('Order not found.');
          }
          if (
            order.status !== 'OUT_FOR_DELIVERY' &&
            order.status !== 'DELIVERED'
          ) {
            throw new ConflictException(
              'COD can be marked collected only after the order is dispatched.',
            );
          }

          const payment = await transaction.payment.findFirst({
            where: {
              orderId,
              method: 'CASH_ON_DELIVERY',
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { id: true, status: true },
          });
          if (!payment) {
            throw new NotFoundException('Cash-on-delivery payment not found.');
          }
          if (payment.status !== 'PENDING') {
            throw new ConflictException(
              `Payment cannot be collected from its ${payment.status} state.`,
            );
          }

          const update = await transaction.payment.updateMany({
            where: { id: payment.id, status: 'PENDING' },
            data: { status: 'PAID', paidAt: new Date() },
          });
          if (update.count !== 1) {
            throw new ConflictException(
              'Payment status changed concurrently. Refresh and retry.',
            );
          }

          return transaction.payment.findUniqueOrThrow({
            where: { id: payment.id },
            select: paymentSelect,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return toPaymentResponse(payment);
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2034')) {
        throw new ConflictException(
          'Payment changed concurrently. Refresh and retry.',
        );
      }

      throw error;
    }
  }

  async cancelPendingCod(
    transaction: Prisma.TransactionClient,
    orderId: string,
  ): Promise<void> {
    const result = await transaction.payment.updateMany({
      where: {
        orderId,
        method: 'CASH_ON_DELIVERY',
        status: 'PENDING',
      },
      data: { status: 'CANCELLED' },
    });

    if (result.count !== 1) {
      throw new ConflictException(
        'Expected exactly one pending COD payment to cancel.',
      );
    }
  }
}

function toPaymentResponse(payment: PaymentRecord) {
  return {
    ...payment,
    amount: payment.amount.toFixed(2),
  };
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}
