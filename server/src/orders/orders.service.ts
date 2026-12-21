import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import type { OrderStatus, ProductUnit } from '../generated/prisma/client.js';
import { assertValidProductQuantity } from '../common/product-quantity.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AdminOrdersQuery,
  CheckoutOrderInput,
  CustomerOrdersQuery,
  UpdateOrderStatusInput,
} from './orders.schemas.js';

const orderSelect = {
  id: true,
  orderNumber: true,
  status: true,
  itemSubtotal: true,
  total: true,
  customerNote: true,
  createdAt: true,
  updatedAt: true,
  items: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      productId: true,
      productName: true,
      unit: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
    },
  },
  payments: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      method: true,
      status: true,
      amount: true,
      createdAt: true,
    },
  },
  delivery: {
    select: {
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
    },
  },
  user: {
    select: {
      id: true,
      name: true,
      phone: true,
    },
  },
} satisfies Prisma.OrderSelect;

type OrderRecord = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
type OrderTransaction = Prisma.TransactionClient;

const deliveryCharge = new Prisma.Decimal(0);
const maximumOrderAmount = new Prisma.Decimal('9999999999.99');
const transitionMap: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly payments: PaymentsService,
  ) {}

  async createOrder(
    userId: string,
    idempotencyKey: string,
    input: CheckoutOrderInput,
  ) {
    const requestHash = hashCheckoutRequest(input);

    try {
      const order = await this.prisma.$transaction(
        async (transaction) => {
          const previousOrder = await this.findByIdempotencyKey(
            transaction,
            userId,
            idempotencyKey,
          );
          if (previousOrder) {
            this.assertSameCheckoutRequest(
              previousOrder.requestHash,
              requestHash,
            );
            return transaction.order.findUniqueOrThrow({
              where: { id: previousOrder.id },
              select: orderSelect,
            });
          }

          const address = await transaction.address.findFirst({
            where: { id: input.addressId, userId },
            select: {
              recipientName: true,
              recipientPhone: true,
              addressLine1: true,
              addressLine2: true,
              locality: true,
              city: true,
              state: true,
              postalCode: true,
              deliveryInstructions: true,
            },
          });
          if (!address) {
            throw new NotFoundException('Delivery address not found.');
          }

          const cart = await transaction.cart.findUnique({
            where: { userId },
            select: {
              id: true,
              items: {
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                select: {
                  productId: true,
                  quantity: true,
                  product: {
                    select: {
                      id: true,
                      name: true,
                      unit: true,
                      unitPrice: true,
                      stockQuantity: true,
                      status: true,
                      category: { select: { isActive: true } },
                    },
                  },
                },
              },
            },
          });
          if (!cart || cart.items.length === 0) {
            throw new BadRequestException('Cannot checkout an empty cart.');
          }

          const orderItems: Array<{
            productId: string;
            productName: string;
            unit: ProductUnit;
            quantity: Prisma.Decimal;
            unitPrice: Prisma.Decimal;
            lineTotal: Prisma.Decimal;
          }> = [];
          let itemSubtotal = new Prisma.Decimal(0);

          for (const item of cart.items) {
            const product = item.product;
            if (product.status !== 'ACTIVE' || !product.category.isActive) {
              throw new ConflictException(
                `${product.name} is no longer available for checkout.`,
              );
            }

            assertValidProductQuantity(product.unit, item.quantity);
            if (item.quantity.greaterThan(product.stockQuantity)) {
              throw new ConflictException(
                `Insufficient stock for ${product.name}.`,
              );
            }

            const lineTotal = product.unitPrice
              .mul(item.quantity)
              .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
            if (lineTotal.greaterThan(maximumOrderAmount)) {
              throw new BadRequestException(
                'Order line total exceeds the supported amount.',
              );
            }
            itemSubtotal = itemSubtotal.plus(lineTotal);
            if (itemSubtotal.greaterThan(maximumOrderAmount)) {
              throw new BadRequestException(
                'Order subtotal exceeds the supported amount.',
              );
            }
            orderItems.push({
              productId: product.id,
              productName: product.name,
              unit: product.unit,
              quantity: item.quantity,
              unitPrice: product.unitPrice,
              lineTotal,
            });
          }

          if (!itemSubtotal.greaterThan(0)) {
            throw new BadRequestException(
              'Order subtotal must be greater than zero.',
            );
          }

          for (const item of orderItems) {
            await this.inventory.reserveStock(transaction, {
              productId: item.productId,
              quantity: item.quantity,
            });
          }

          const total = itemSubtotal.plus(deliveryCharge);
          const order = await transaction.order.create({
            data: {
              orderNumber: createOrderNumber(),
              userId,
              idempotencyKey,
              requestHash,
              status: 'PENDING',
              itemSubtotal,
              total,
              customerNote: input.customerNote ?? null,
              items: { create: orderItems },
              payments: {
                create: {
                  method: 'CASH_ON_DELIVERY',
                  status: 'PENDING',
                  amount: total,
                },
              },
              delivery: {
                create: {
                  ...address,
                  status: 'PENDING',
                  deliveryCharge,
                },
              },
            },
            select: orderSelect,
          });

          await transaction.cartItem.deleteMany({
            where: { cartId: cart.id },
          });

          return order;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      return this.toOrderResponse(order);
    } catch (error) {
      if (
        isPrismaErrorCode(error, 'P2002') ||
        isPrismaErrorCode(error, 'P2034')
      ) {
        const replay = await this.findByIdempotencyKey(
          this.prisma,
          userId,
          idempotencyKey,
        );
        if (replay) {
          this.assertSameCheckoutRequest(replay.requestHash, requestHash);
          const order = await this.prisma.order.findUniqueOrThrow({
            where: { id: replay.id },
            select: orderSelect,
          });
          return this.toOrderResponse(order);
        }

        if (isPrismaErrorCode(error, 'P2034')) {
          throw new ConflictException(
            'Checkout changed concurrently. Retry with the same Idempotency-Key.',
          );
        }

        throw new ConflictException(
          'Unable to create a unique order. Please retry checkout.',
        );
      }

      throw error;
    }
  }

  async listForCustomer(userId: string, query: CustomerOrdersQuery) {
    const where = { userId };
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: orderSelect,
      }),
      this.prisma.order.count({ where }),
    ]);

    return this.toPaginatedResponse(orders, query.page, query.pageSize, total);
  }

  async listForAdmin(query: AdminOrdersQuery) {
    const where: Prisma.OrderWhereInput = {};
    if (query.status) {
      where.status = query.status;
    }
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: orderSelect,
      }),
      this.prisma.order.count({ where }),
    ]);

    return this.toPaginatedResponse(orders, query.page, query.pageSize, total);
  }

  async findForCustomer(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      select: orderSelect,
    });
    if (!order) {
      throw new NotFoundException('Order not found.');
    }

    return this.toOrderResponse(order);
  }

  async findForAdmin(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: orderSelect,
    });
    if (!order) {
      throw new NotFoundException('Order not found.');
    }

    return this.toOrderResponse(order);
  }

  async cancelForCustomer(userId: string, orderId: string) {
    return this.transitionOrder(orderId, 'CANCELLED', userId);
  }

  async updateStatus(orderId: string, input: UpdateOrderStatusInput) {
    return this.transitionOrder(orderId, input.status);
  }

  private async transitionOrder(
    orderId: string,
    nextStatus: OrderStatus,
    userId?: string,
  ) {
    const order = await this.runOrderTransaction(async (transaction) => {
      const current = await transaction.order.findFirst({
        where: { id: orderId, ...(userId ? { userId } : {}) },
        select: {
          id: true,
          status: true,
          items: {
            select: {
              productId: true,
              quantity: true,
              unit: true,
            },
          },
        },
      });
      if (!current) {
        throw new NotFoundException('Order not found.');
      }

      if (!transitionMap[current.status].includes(nextStatus)) {
        throw new ConflictException(
          `Order cannot transition from ${current.status} to ${nextStatus}.`,
        );
      }

      if (nextStatus === 'CANCELLED') {
        for (const item of current.items) {
          await this.inventory.restoreStock(
            transaction,
            {
              productId: item.productId,
              quantity: item.quantity,
            },
            item.unit,
          );
        }
        await this.payments.cancelPendingCod(transaction, current.id);
      }

      if (nextStatus === 'CANCELLED') {
        const deliveryUpdate = await transaction.delivery.updateMany({
          where: {
            orderId: current.id,
            status: { in: ['PENDING', 'ASSIGNED', 'FAILED'] },
          },
          data: { status: 'CANCELLED' },
        });
        if (deliveryUpdate.count !== 1) {
          throw new ConflictException(
            'Delivery status does not allow this order cancellation.',
          );
        }
      } else if (nextStatus === 'OUT_FOR_DELIVERY') {
        const deliveryUpdate = await transaction.delivery.updateMany({
          where: { orderId: current.id, status: 'ASSIGNED' },
          data: { status: 'OUT_FOR_DELIVERY' },
        });
        if (deliveryUpdate.count !== 1) {
          throw new ConflictException(
            'Delivery must be assigned before the order is dispatched.',
          );
        }
      } else if (nextStatus === 'DELIVERED') {
        const deliveryUpdate = await transaction.delivery.updateMany({
          where: { orderId: current.id, status: 'OUT_FOR_DELIVERY' },
          data: { status: 'DELIVERED', deliveredAt: new Date() },
        });
        if (deliveryUpdate.count !== 1) {
          throw new ConflictException(
            'Delivery must be out for delivery before it can be completed.',
          );
        }
      }

      const update = await transaction.order.updateMany({
        where: {
          id: current.id,
          status: current.status,
          ...(userId ? { userId } : {}),
        },
        data: {
          status: nextStatus,
          ...(nextStatus === 'CANCELLED' ? { cancelledAt: new Date() } : {}),
        },
      });
      if (update.count !== 1) {
        throw new ConflictException(
          'Order status changed concurrently. Refresh and retry.',
        );
      }

      return transaction.order.findUniqueOrThrow({
        where: { id: current.id },
        select: orderSelect,
      });
    });

    return this.toOrderResponse(order);
  }

  private async runOrderTransaction<T>(
    operation: (transaction: OrderTransaction) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2034')) {
        throw new ConflictException(
          'Order changed concurrently. Refresh and retry.',
        );
      }
      if (isPrismaErrorCode(error, 'P2025')) {
        throw new NotFoundException('Order not found.');
      }

      throw error;
    }
  }

  private async findByIdempotencyKey(
    client: Pick<Prisma.TransactionClient, 'order'>,
    userId: string,
    idempotencyKey: string,
  ) {
    return client.order.findUnique({
      where: {
        userId_idempotencyKey: { userId, idempotencyKey },
      },
      select: { id: true, requestHash: true },
    });
  }

  private assertSameCheckoutRequest(
    existingHash: string | null,
    requestedHash: string,
  ): void {
    if (!existingHash || existingHash !== requestedHash) {
      throw new ConflictException(
        'Idempotency-Key was already used with a different checkout request.',
      );
    }
  }

  private toPaginatedResponse(
    orders: OrderRecord[],
    page: number,
    pageSize: number,
    total: number,
  ) {
    return {
      items: orders.map((order) => this.toOrderResponse(order)),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  private toOrderResponse(order: OrderRecord) {
    return {
      ...order,
      itemSubtotal: order.itemSubtotal.toFixed(2),
      total: order.total.toFixed(2),
      items: order.items.map((item) => ({
        ...item,
        quantity: item.quantity.toFixed(3),
        unitPrice: item.unitPrice.toFixed(2),
        lineTotal: item.lineTotal.toFixed(2),
      })),
      payments: order.payments.map((payment) => ({
        ...payment,
        amount: payment.amount.toFixed(2),
      })),
      delivery: order.delivery
        ? {
            ...order.delivery,
            deliveryCharge: order.delivery.deliveryCharge.toFixed(2),
          }
        : null,
    };
  }
}

function hashCheckoutRequest(input: CheckoutOrderInput): string {
  const canonicalInput = JSON.stringify({
    addressId: input.addressId,
    customerNote: input.customerNote ?? null,
  });
  return createHash('sha256').update(canonicalInput).digest('hex');
}

function createOrderNumber(): string {
  return `BF${randomUUID().replace(/-/g, '').slice(0, 30).toUpperCase()}`;
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}
