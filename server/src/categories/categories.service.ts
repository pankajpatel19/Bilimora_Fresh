import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateCategoryInput,
  UpdateCategoryInput,
} from './categories.schemas.js';

const categorySelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  listActive() {
    return this.prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: categorySelect,
    });
  }

  listAll() {
    return this.prisma.category.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: categorySelect,
    });
  }

  async findActiveById(id: string) {
    const category = await this.prisma.category.findFirst({
      where: { id, isActive: true },
      select: categorySelect,
    });
    if (!category) {
      throw new NotFoundException('Category not found.');
    }

    return category;
  }

  async create(data: CreateCategoryInput) {
    try {
      return await this.prisma.category.create({
        data,
        select: categorySelect,
      });
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2002')) {
        throw new ConflictException(
          'A category with that slug already exists.',
        );
      }

      throw error;
    }
  }

  async update(id: string, data: UpdateCategoryInput) {
    try {
      return await this.prisma.category.update({
        where: { id },
        data,
        select: categorySelect,
      });
    } catch (error) {
      if (isPrismaErrorCode(error, 'P2002')) {
        throw new ConflictException(
          'A category with that slug already exists.',
        );
      }
      if (isPrismaErrorCode(error, 'P2025')) {
        throw new NotFoundException('Category not found.');
      }

      throw error;
    }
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
