import { NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminService } from './admin.service.js';

describe('AdminService', () => {
  const customerId = '00000000-0000-4000-8000-000000000001';
  const customer = {
    id: customerId,
    name: 'Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  function makeService() {
    const prisma = {
      user: {
        groupBy: jest.fn().mockResolvedValue([
          { isActive: true, _count: { _all: 8 } },
          { isActive: false, _count: { _all: 2 } },
        ]),
        findMany: jest.fn().mockResolvedValue([customer]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue({
          ...customer,
          addresses: [],
          _count: { orders: 2 },
        }),
      },
      product: {
        groupBy: jest.fn().mockResolvedValue([
          { status: 'ACTIVE', _count: { _all: 4 } },
          { status: 'UNAVAILABLE', _count: { _all: 1 } },
        ]),
      },
      category: {
        groupBy: jest
          .fn()
          .mockResolvedValue([{ isActive: true, _count: { _all: 3 } }]),
      },
      order: {
        groupBy: jest.fn().mockResolvedValue([
          { status: 'PENDING', _count: { _all: 2 } },
          { status: 'DELIVERED', _count: { _all: 7 } },
        ]),
      },
      delivery: {
        groupBy: jest
          .fn()
          .mockResolvedValue([{ status: 'FAILED', _count: { _all: 1 } }]),
      },
      payment: {
        aggregate: jest.fn().mockResolvedValue({
          _count: { _all: 2 },
          _sum: { amount: { toFixed: () => '125.50' } },
        }),
      },
    };

    return {
      prisma,
      service: new AdminService(prisma as unknown as PrismaService),
    };
  }

  it('aggregates dashboard counts by domain status and pending COD amount', async () => {
    const { prisma, service } = makeService();

    const summary = await service.getDashboardSummary();

    expect(summary).toEqual({
      customers: { total: 10, active: 8, inactive: 2 },
      products: { active: 4, unavailable: 1, archived: 0 },
      categories: { active: 3, inactive: 0 },
      orders: {
        pending: 2,
        confirmed: 0,
        preparing: 0,
        outForDelivery: 0,
        delivered: 7,
        cancelled: 0,
      },
      deliveries: {
        pending: 0,
        assigned: 0,
        outForDelivery: 0,
        delivered: 0,
        failed: 1,
        cancelled: 0,
      },
      payments: { pendingCodCount: 2, pendingCodAmount: '125.50' },
    });
    expect(prisma.payment.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { method: 'CASH_ON_DELIVERY', status: 'PENDING' },
      }),
    );
  });

  it('searches and paginates only customer accounts', async () => {
    const { prisma, service } = makeService();

    await service.listCustomers({
      q: 'bili',
      isActive: true,
      page: 2,
      pageSize: 10,
    });

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          role: 'CUSTOMER',
          isActive: true,
          OR: [
            { name: { contains: 'bili', mode: 'insensitive' } },
            { email: { contains: 'bili', mode: 'insensitive' } },
            { phone: { contains: 'bili' } },
          ],
        },
        skip: 10,
        take: 10,
      }),
    );
  });

  it('returns customer addresses and order count without credential fields', async () => {
    const { prisma, service } = makeService();

    const result = await service.findCustomerById(customerId);

    expect(result).toMatchObject({
      id: customerId,
      _count: { orders: 2 },
      addresses: [],
    });
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: customerId, role: 'CUSTOMER' },
        select: expect.not.objectContaining({
          passwordHash: true,
          authSessions: true,
        }),
      }),
    );
  });

  it('returns not found instead of exposing admin accounts as customers', async () => {
    const { prisma, service } = makeService();
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(service.findCustomerById(customerId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
