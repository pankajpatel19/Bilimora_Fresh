import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CustomerListQuery } from './admin.schemas.js';

const customerSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

const customerAddressSelect = {
  id: true,
  label: true,
  recipientName: true,
  recipientPhone: true,
  addressLine1: true,
  addressLine2: true,
  locality: true,
  city: true,
  state: true,
  postalCode: true,
  deliveryInstructions: true,
  createdAt: true,
} satisfies Prisma.AddressSelect;

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboardSummary() {
    const [
      customerGroups,
      productGroups,
      categoryGroups,
      orderGroups,
      deliveryGroups,
      pendingCodPayments,
    ] = await Promise.all([
      this.prisma.user.groupBy({
        by: ['isActive'],
        where: { role: 'CUSTOMER' },
        _count: { _all: true },
      }),
      this.prisma.product.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.category.groupBy({
        by: ['isActive'],
        _count: { _all: true },
      }),
      this.prisma.order.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.delivery.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          method: 'CASH_ON_DELIVERY',
          status: 'PENDING',
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
    ]);

    const customersByActivity = new Map(
      customerGroups.map((group) => [group.isActive, group._count._all]),
    );
    const categoriesByActivity = new Map(
      categoryGroups.map((group) => [group.isActive, group._count._all]),
    );
    const productsByStatus = new Map(
      productGroups.map((group) => [group.status, group._count._all]),
    );
    const ordersByStatus = new Map(
      orderGroups.map((group) => [group.status, group._count._all]),
    );
    const deliveriesByStatus = new Map(
      deliveryGroups.map((group) => [group.status, group._count._all]),
    );

    return {
      customers: {
        total:
          (customersByActivity.get(true) ?? 0) +
          (customersByActivity.get(false) ?? 0),
        active: customersByActivity.get(true) ?? 0,
        inactive: customersByActivity.get(false) ?? 0,
      },
      products: {
        active: productsByStatus.get('ACTIVE') ?? 0,
        unavailable: productsByStatus.get('UNAVAILABLE') ?? 0,
        archived: productsByStatus.get('ARCHIVED') ?? 0,
      },
      categories: {
        active: categoriesByActivity.get(true) ?? 0,
        inactive: categoriesByActivity.get(false) ?? 0,
      },
      orders: {
        pending: ordersByStatus.get('PENDING') ?? 0,
        confirmed: ordersByStatus.get('CONFIRMED') ?? 0,
        preparing: ordersByStatus.get('PREPARING') ?? 0,
        outForDelivery: ordersByStatus.get('OUT_FOR_DELIVERY') ?? 0,
        delivered: ordersByStatus.get('DELIVERED') ?? 0,
        cancelled: ordersByStatus.get('CANCELLED') ?? 0,
      },
      deliveries: {
        pending: deliveriesByStatus.get('PENDING') ?? 0,
        assigned: deliveriesByStatus.get('ASSIGNED') ?? 0,
        outForDelivery: deliveriesByStatus.get('OUT_FOR_DELIVERY') ?? 0,
        delivered: deliveriesByStatus.get('DELIVERED') ?? 0,
        failed: deliveriesByStatus.get('FAILED') ?? 0,
        cancelled: deliveriesByStatus.get('CANCELLED') ?? 0,
      },
      payments: {
        pendingCodCount: pendingCodPayments._count._all,
        pendingCodAmount: pendingCodPayments._sum.amount?.toFixed(2) ?? '0.00',
      },
    };
  }

  async listCustomers(query: CustomerListQuery) {
    const where: Prisma.UserWhereInput = { role: 'CUSTOMER' };
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { email: { contains: query.q, mode: 'insensitive' } },
        { phone: { contains: query.q } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: customerSelect,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async findCustomerById(customerId: string) {
    const customer = await this.prisma.user.findFirst({
      where: { id: customerId, role: 'CUSTOMER' },
      select: {
        ...customerSelect,
        addresses: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: customerAddressSelect,
        },
        _count: {
          select: { orders: true },
        },
      },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found.');
    }

    return customer;
  }
}
