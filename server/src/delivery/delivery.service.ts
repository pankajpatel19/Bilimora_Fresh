import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type {
  DeliveryStatus,
  OrderStatus,
} from '../generated/prisma/client.js';
import { OrdersService } from '../orders/orders.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AdminDeliveriesQuery,
  UpdateDeliveryStatusInput,
} from './delivery.schemas.js';

const deliverySelect = {
  id: true,
  orderId: true,
  status: true,
  recipientName: true,
  recipientPhone: true,
  addressLine1: true,
  addressLine2: true,
  locality: true,
  city: true,
  state: true,
  postalCode: true,
  deliveryInstructions: true,
  deliveryCharge: true,
  scheduledAt: true,
  deliveredAt: true,
  createdAt: true,
  updatedAt: true,
  order: {
    select: {
      orderNumber: true,
      status: true,
      user: {
        select: {
          id: true,
          name: true,
          phone: true,
        },
      },
    },
  },
} satisfies Prisma.DeliverySelect;

type DeliveryRecord = Prisma.DeliveryGetPayload<{
  select: typeof deliverySelect;
}>;

const deliveryTransitions: Record<DeliveryStatus, readonly DeliveryStatus[]> = {
  PENDING: ['ASSIGNED'],
  ASSIGNED: ['OUT_FOR_DELIVERY', 'FAILED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED'],
  DELIVERED: [],
  FAILED: ['ASSIGNED'],
  CANCELLED: [],
};

@Injectable()
export class DeliveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
  ) {}

  async listForAdmin(query: AdminDeliveriesQuery) {
    const where: Prisma.DeliveryWhereInput = {};
    if (query.status) {
      where.status = query.status;
    }

    const [deliveries, total] = await Promise.all([
      this.prisma.delivery.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: deliverySelect,
      }),
      this.prisma.delivery.count({ where }),
    ]);

    return {
      items: deliveries.map(toDeliveryResponse),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async findForAdmin(orderId: string) {
    const delivery = await this.prisma.delivery.findUnique({
      where: { orderId },
      select: deliverySelect,
    });
    if (!delivery) {
      throw new NotFoundException('Delivery not found.');
    }

    return toDeliveryResponse(delivery);
  }

  async findForCustomer(userId: string, orderId: string) {
    const delivery = await this.prisma.delivery.findFirst({
      where: {
        orderId,
        order: { is: { userId } },
      },
      select: deliverySelect,
    });
    if (!delivery) {
      throw new NotFoundException('Delivery not found.');
    }

    return toDeliveryResponse(delivery);
  }

  async updateStatus(orderId: string, input: UpdateDeliveryStatusInput) {
    const current = await this.prisma.delivery.findUnique({
      where: { orderId },
      select: {
        id: true,
        status: true,
        order: { select: { status: true } },
      },
    });
    if (!current) {
      throw new NotFoundException('Delivery not found.');
    }

    assertDeliveryTransition(current.status, input.status);

    if (input.status === 'DELIVERED') {
      await this.orders.updateStatus(orderId, { status: 'DELIVERED' });
      return this.findForAdmin(orderId);
    }
    if (
      input.status === 'OUT_FOR_DELIVERY' &&
      current.order.status !== 'OUT_FOR_DELIVERY'
    ) {
      await this.orders.updateStatus(orderId, {
        status: 'OUT_FOR_DELIVERY',
      });
      return this.findForAdmin(orderId);
    }

    return this.updateNonTerminalStatus(orderId, input.status);
  }

  private async updateNonTerminalStatus(
    orderId: string,
    status: 'ASSIGNED' | 'OUT_FOR_DELIVERY' | 'FAILED',
  ) {
    try {
      const delivery = await this.prisma.$transaction(
        async (transaction) => {
          const current = await transaction.delivery.findUnique({
            where: { orderId },
            select: {
              id: true,
              status: true,
              order: { select: { status: true } },
            },
          });
          if (!current) {
            throw new NotFoundException('Delivery not found.');
          }

          assertDeliveryTransition(current.status, status);
          assertOrderAllowsDeliveryStatus(current.order.status, status);

          const updated = await transaction.delivery.updateMany({
            where: { id: current.id, status: current.status },
            data: { status },
          });
          if (updated.count !== 1) {
            throw new ConflictException(
              'Delivery status changed concurrently. Refresh and retry.',
            );
          }

          return transaction.delivery.findUniqueOrThrow({
            where: { id: current.id },
            select: deliverySelect,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      return toDeliveryResponse(delivery);
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2034')) {
        throw new ConflictException(
          'Delivery changed concurrently. Refresh and retry.',
        );
      }

      throw error;
    }
  }
}

function assertDeliveryTransition(
  current: DeliveryStatus,
  next: DeliveryStatus,
): void {
  if (!deliveryTransitions[current].includes(next)) {
    throw new ConflictException(
      `Delivery cannot transition from ${current} to ${next}.`,
    );
  }
}

function assertOrderAllowsDeliveryStatus(
  orderStatus: OrderStatus,
  deliveryStatus: DeliveryStatus,
): void {
  if (
    deliveryStatus === 'ASSIGNED' &&
    !['CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY'].includes(orderStatus)
  ) {
    throw new ConflictException(
      'Only confirmed or preparing orders can be assigned for delivery.',
    );
  }

  if (
    deliveryStatus === 'FAILED' &&
    !['PREPARING', 'OUT_FOR_DELIVERY'].includes(orderStatus)
  ) {
    throw new ConflictException(
      'A delivery attempt can fail only for a preparing or dispatched order.',
    );
  }
}

function toDeliveryResponse(delivery: DeliveryRecord) {
  return {
    ...delivery,
    deliveryCharge: delivery.deliveryCharge.toFixed(2),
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
