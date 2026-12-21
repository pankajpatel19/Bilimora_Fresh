import { Injectable, NotFoundException } from '@nestjs/common';
import { normalizePhoneNumber } from '../common/phone-number.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateAddressInput,
  UpdateAddressInput,
  UpdateProfileInput,
} from './users.schemas.js';

const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
} as const;

const addressSelect = {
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
  updatedAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findForAuthentication(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
      select: {
        ...publicUserSelect,
        passwordHash: true,
        isActive: true,
      },
    });
  }

  findForPasswordReset(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        isActive: true,
      },
    });
  }

  findForPasswordChange(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        passwordHash: true,
        isActive: true,
      },
    });
  }

  findPublicById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      select: publicUserSelect,
    });
  }

  async updateProfile(id: string, data: UpdateProfileInput) {
    try {
      return await this.prisma.user.update({
        where: { id },
        data,
        select: publicUserSelect,
      });
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2025')) {
        throw new NotFoundException('User not found.');
      }

      throw error;
    }
  }

  findAddresses(userId: string) {
    return this.prisma.address.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: addressSelect,
    });
  }

  async findAddressById(userId: string, addressId: string) {
    const address = await this.prisma.address.findFirst({
      where: { id: addressId, userId },
      select: addressSelect,
    });
    if (!address) {
      throw new NotFoundException('Address not found.');
    }

    return address;
  }

  createAddress(userId: string, data: CreateAddressInput) {
    const { recipientPhone, ...addressData } = data;
    return this.prisma.address.create({
      data: {
        ...addressData,
        recipientPhone: normalizePhoneNumber(recipientPhone),
        userId,
      },
      select: addressSelect,
    });
  }

  async updateAddress(
    userId: string,
    addressId: string,
    data: UpdateAddressInput,
  ) {
    const updateData =
      data.recipientPhone === undefined
        ? data
        : {
            ...data,
            recipientPhone: normalizePhoneNumber(data.recipientPhone),
          };

    try {
      return await this.prisma.address.update({
        where: { id: addressId, userId },
        data: updateData,
        select: addressSelect,
      });
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2025')) {
        throw new NotFoundException('Address not found.');
      }

      throw error;
    }
  }

  async deleteAddress(userId: string, addressId: string): Promise<void> {
    const result = await this.prisma.address.deleteMany({
      where: { id: addressId, userId },
    });
    if (result.count === 0) {
      throw new NotFoundException('Address not found.');
    }
  }

  createCustomer(data: {
    name: string;
    email: string;
    phone: string;
    passwordHash: string;
  }) {
    return this.prisma.user.create({
      data: {
        ...data,
        role: 'CUSTOMER',
      },
      select: publicUserSelect,
    });
  }
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}
