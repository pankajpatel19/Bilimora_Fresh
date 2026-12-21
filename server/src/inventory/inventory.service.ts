import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { ProductUnit } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const maximumStockQuantity = new Prisma.Decimal('999999999.999');
const stockSelect = {
  id: true,
  name: true,
  unit: true,
  stockQuantity: true,
  status: true,
  updatedAt: true,
} satisfies Prisma.ProductSelect;

export interface StockReservation {
  productId: string;
  quantity: Prisma.Decimal;
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async getStock(productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: stockSelect,
    });

    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    return product;
  }

  async adjustStock(productId: string, deltaValue: string) {
    const delta = new Prisma.Decimal(deltaValue);
    if (
      !delta.isFinite() ||
      delta.isZero() ||
      delta.decimalPlaces() > 3 ||
      delta.abs().greaterThan(maximumStockQuantity)
    ) {
      throw new BadRequestException(
        'Stock adjustment must be non-zero, fit the supported range, and use at most three decimal places.',
      );
    }

    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, unit: true },
    });
    if (!product) {
      throw new NotFoundException('Product not found.');
    }
    this.validateUnitQuantity(product.unit, delta.abs());

    const stockQuantityCondition = delta.isNegative()
      ? { gte: delta.abs() }
      : { lte: maximumStockQuantity.minus(delta) };
    const result = await this.prisma.product.updateMany({
      where: {
        id: productId,
        stockQuantity: stockQuantityCondition,
      },
      data: { stockQuantity: { increment: delta } },
    });

    if (result.count !== 1) {
      const currentProduct = await this.prisma.product.findUnique({
        where: { id: productId },
        select: { id: true },
      });
      if (!currentProduct) {
        throw new NotFoundException('Product not found.');
      }

      throw new ConflictException(
        delta.isNegative()
          ? 'Insufficient stock for this adjustment.'
          : 'Stock adjustment exceeds the supported maximum.',
      );
    }

    return this.getStock(productId);
  }

  async reserveStock(
    transaction: Prisma.TransactionClient,
    reservation: StockReservation,
  ): Promise<void> {
    this.validatePositiveQuantity(reservation.quantity);

    const product = await transaction.product.findUnique({
      where: { id: reservation.productId },
      select: { id: true, unit: true, status: true },
    });
    if (!product) {
      throw new NotFoundException('Product not found.');
    }
    if (product.status !== 'ACTIVE') {
      throw new ConflictException('Product is not available for sale.');
    }
    this.validateUnitQuantity(product.unit, reservation.quantity);

    const result = await transaction.product.updateMany({
      where: {
        id: reservation.productId,
        status: 'ACTIVE',
        category: { is: { isActive: true } },
        stockQuantity: { gte: reservation.quantity },
      },
      data: { stockQuantity: { decrement: reservation.quantity } },
    });

    if (result.count !== 1) {
      throw new ConflictException(
        'Product became unavailable or has insufficient stock.',
      );
    }
  }

  async restoreStock(
    transaction: Prisma.TransactionClient,
    reservation: StockReservation,
    orderUnit: ProductUnit,
  ): Promise<void> {
    this.validatePositiveQuantity(reservation.quantity);
    this.validateUnitQuantity(orderUnit, reservation.quantity);

    const product = await transaction.product.findUnique({
      where: { id: reservation.productId },
      select: { id: true, unit: true },
    });
    if (!product) {
      throw new NotFoundException('Product not found.');
    }
    if (product.unit !== orderUnit) {
      throw new ConflictException(
        'Product unit differs from the order snapshot; stock was not restored.',
      );
    }

    const result = await transaction.product.updateMany({
      where: {
        id: reservation.productId,
        stockQuantity: {
          lte: maximumStockQuantity.minus(reservation.quantity),
        },
      },
      data: { stockQuantity: { increment: reservation.quantity } },
    });

    if (result.count !== 1) {
      throw new ConflictException(
        'Restoring this quantity would exceed the supported stock maximum.',
      );
    }
  }

  private validatePositiveQuantity(quantity: Prisma.Decimal): void {
    if (
      !quantity.isFinite() ||
      !quantity.greaterThan(0) ||
      quantity.decimalPlaces() > 3 ||
      quantity.greaterThan(maximumStockQuantity)
    ) {
      throw new BadRequestException(
        'Quantity must be positive, fit the supported range, and use at most three decimal places.',
      );
    }
  }

  private validateUnitQuantity(
    unit: ProductUnit,
    quantity: Prisma.Decimal,
  ): void {
    if (
      (unit === 'PIECE' || unit === 'BUNCH') &&
      !quantity.isInteger()
    ) {
      throw new BadRequestException(
        `${unit} quantities must be whole numbers.`,
      );
    }
  }
}
