import { NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from './users.service.js';

describe('UsersService', () => {
  const profile = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Updated Customer',
    email: 'customer@example.com',
    phone: '+919876543210',
    role: 'CUSTOMER',
  };
  const address = {
    id: '00000000-0000-4000-8000-000000000002',
    label: 'Home',
    recipientName: 'Customer',
    recipientPhone: '+919876543210',
    addressLine1: '12 Market Road',
    addressLine2: null,
    locality: 'Bilimora',
    city: 'Bilimora',
    state: 'Gujarat',
    postalCode: '396321',
    deliveryInstructions: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  const makeService = () => {
    const prisma = {
      user: {
        update: jest.fn().mockResolvedValue(profile),
      },
      address: {
        findMany: jest.fn().mockResolvedValue([address]),
        findFirst: jest.fn().mockResolvedValue(address),
        create: jest.fn().mockResolvedValue(address),
        update: jest.fn().mockResolvedValue(address),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };

    return {
      prisma,
      service: new UsersService(prisma as unknown as PrismaService),
    };
  };

  it('updates only the authenticated user and returns the safe public profile', async () => {
    const { prisma, service } = makeService();

    await expect(
      service.updateProfile(profile.id, { name: profile.name }),
    ).resolves.toEqual(profile);

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: profile.id },
      data: { name: profile.name },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
      },
    });
  });

  it('returns not found if the authenticated user no longer exists', async () => {
    const { prisma, service } = makeService();
    prisma.user.update.mockRejectedValue(
      Object.assign(new Error('Record not found.'), { code: 'P2025' }),
    );

    await expect(
      service.updateProfile(profile.id, { name: profile.name }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('scopes address reads to the authenticated user', async () => {
    const { prisma, service } = makeService();

    await expect(
      service.findAddressById(profile.id, address.id),
    ).resolves.toEqual(address);

    expect(prisma.address.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: address.id, userId: profile.id },
      }),
    );
  });

  it('normalizes the recipient phone and assigns address ownership on create', async () => {
    const { prisma, service } = makeService();

    await service.createAddress(profile.id, {
      recipientName: 'Customer',
      recipientPhone: '9876543210',
      addressLine1: '12 Market Road',
      locality: 'Bilimora',
      city: 'Bilimora',
      state: 'Gujarat',
      postalCode: '396321',
    });

    expect(prisma.address.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: profile.id,
          recipientPhone: '+919876543210',
        }),
      }),
    );
  });

  it('updates and deletes addresses only when owned by the authenticated user', async () => {
    const { prisma, service } = makeService();

    await service.updateAddress(profile.id, address.id, {
      recipientPhone: '9876543210',
    });
    expect(prisma.address.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: address.id, userId: profile.id },
        data: { recipientPhone: '+919876543210' },
      }),
    );

    await service.deleteAddress(profile.id, address.id);
    expect(prisma.address.deleteMany).toHaveBeenCalledWith({
      where: { id: address.id, userId: profile.id },
    });
  });

  it('returns not found when an address is not owned by the user', async () => {
    const { prisma, service } = makeService();
    prisma.address.findFirst.mockResolvedValue(null);

    await expect(
      service.findAddressById(profile.id, address.id),
    ).rejects.toBeInstanceOf(NotFoundException);

    prisma.address.deleteMany.mockResolvedValue({ count: 0 });
    await expect(
      service.deleteAddress(profile.id, address.id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
