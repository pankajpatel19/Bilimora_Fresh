import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { ProductUnit } from '../generated/prisma/client.js';

export const MAX_STOCK_QUANTITY = new Prisma.Decimal('999999999.999');

export function assertValidProductQuantity(
  unit: ProductUnit,
  quantity: Prisma.Decimal,
): void {
  if (
    !quantity.isFinite() ||
    !quantity.greaterThan(0) ||
    quantity.decimalPlaces() > 3 ||
    quantity.greaterThan(MAX_STOCK_QUANTITY)
  ) {
    throw new BadRequestException(
      'Quantity must be positive, fit the supported range, and use at most three decimal places.',
    );
  }

  if (
    (unit === 'PIECE' || unit === 'BUNCH') &&
    !quantity.isInteger()
  ) {
    throw new BadRequestException(
      `${unit} quantities must be whole numbers.`,
    );
  }
}
