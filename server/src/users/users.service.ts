import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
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
