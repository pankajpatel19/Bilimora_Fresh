import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { assertValidProductQuantity } from '../common/product-quantity.js';
import { ProductsService } from '../products/products.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AddCartItemInput,
  UpdateCartItemInput,
} from './cart.schemas.js';

const cartSelect = {
  id: true,
  items: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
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
          images: {
            take: 1,
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            select: { url: true, altText: true },
          },
        },
      },
    },
  },
} satisfies Prisma.CartSelect;

type CartRecord = Prisma.CartGetPayload<{ select: typeof cartSelect }>;
type CartReader = Pick<Prisma.TransactionClient, 'cart'>;

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
  ) {}

  async getCart(userId: string) {
    return this.buildCart(this.prisma, userId);
  }

  async addItem(userId: string, input: AddCartItemInput) {
    const quantity = new Prisma.Decimal(input.quantity);

    return this.withSerializableTransaction(async (transaction) => {
      const product = await this.getPurchasableProduct(
        transaction,
        input.productId,
      );
      assertValidProductQuantity(product.unit, quantity);

      const cart = await transaction.cart.upsert({
        where: { userId },
        create: { userId },
        update: {},
        select: { id: true },
      });
      const existingItem = await transaction.cartItem.findUnique({
        where: {
          cartId_productId: {
            cartId: cart.id,
            productId: input.productId,
          },
        },
        select: { id: true, quantity: true },
      });
      const nextQuantity = (existingItem?.quantity ?? new Prisma.Decimal(0))
        .plus(quantity);
      assertValidProductQuantity(product.unit, nextQuantity);
      this.assertInStock(product.stockQuantity, nextQuantity);

      if (existingItem) {
        await transaction.cartItem.update({
          where: { id: existingItem.id, cartId: cart.id },
          data: { quantity: nextQuantity },
        });
      } else {
        await transaction.cartItem.create({
          data: {
            cartId: cart.id,
            productId: input.productId,
            quantity: nextQuantity,
          },
        });
      }

      return this.buildCart(transaction, userId);
    });
  }

  async updateItem(
    userId: string,
    itemId: string,
    input: UpdateCartItemInput,
  ) {
    const quantity = new Prisma.Decimal(input.quantity);

    return this.withSerializableTransaction(async (transaction) => {
      const item = await transaction.cartItem.findFirst({
        where: { id: itemId, cart: { is: { userId } } },
        select: { id: true, cartId: true, productId: true },
      });
      if (!item) {
        throw new NotFoundException('Cart item not found.');
      }

      const product = await this.getPurchasableProduct(
        transaction,
        item.productId,
      );
      assertValidProductQuantity(product.unit, quantity);
      this.assertInStock(product.stockQuantity, quantity);

      await transaction.cartItem.update({
        where: { id: item.id, cartId: item.cartId },
        data: { quantity },
      });

      return this.buildCart(transaction, userId);
    });
  }

  async removeItem(userId: string, itemId: string) {
    return this.withSerializableTransaction(async (transaction) => {
      const cart = await transaction.cart.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!cart) {
        throw new NotFoundException('Cart item not found.');
      }

      const result = await transaction.cartItem.deleteMany({
        where: { id: itemId, cartId: cart.id },
      });
      if (result.count !== 1) {
        throw new NotFoundException('Cart item not found.');
      }

      return this.buildCart(transaction, userId);
    });
  }

  async clearCart(userId: string) {
    return this.withSerializableTransaction(async (transaction) => {
      const cart = await transaction.cart.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (cart) {
        await transaction.cartItem.deleteMany({
          where: { cartId: cart.id },
        });
      }

      return this.buildCart(transaction, userId);
    });
  }

  private async getPurchasableProduct(
    transaction: Prisma.TransactionClient,
    productId: string,
  ) {
    const product = await this.products.findForCart(transaction, productId);
    if (!product) {
      throw new NotFoundException('Product not found.');
    }
    if (product.status !== 'ACTIVE' || !product.category.isActive) {
      throw new ConflictException('Product is not currently available.');
    }

    return product;
  }

  private assertInStock(
    availableStock: Prisma.Decimal,
    requestedQuantity: Prisma.Decimal,
  ): void {
    if (requestedQuantity.greaterThan(availableStock)) {
      throw new ConflictException(
        'Requested quantity exceeds current available stock.',
      );
    }
  }

  private async buildCart(client: CartReader, userId: string) {
    const cart = await client.cart.findUnique({
      where: { userId },
      select: cartSelect,
    });
    if (!cart) {
      return this.emptyCart(null);
    }

    return this.toCartResponse(cart);
  }

  private toCartResponse(cart: CartRecord) {
    let itemSubtotal = new Prisma.Decimal(0);
    const items = cart.items.map((item) => {
      const lineSubtotal = item.product.unitPrice
        .mul(item.quantity)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      itemSubtotal = itemSubtotal.plus(lineSubtotal);

      const availability = getAvailability(item);
      return {
        id: item.id,
        productId: item.productId,
        quantity: item.quantity.toFixed(3),
        product: {
          id: item.product.id,
          name: item.product.name,
          unit: item.product.unit,
          unitPrice: item.product.unitPrice.toFixed(2),
          imageUrl: item.product.images[0]?.url ?? null,
          imageAltText: item.product.images[0]?.altText ?? null,
        },
        lineSubtotal: lineSubtotal.toFixed(2),
        available: availability === 'AVAILABLE',
        availability,
      };
    });

    return {
      cartId: cart.id,
      items,
      itemSubtotal: itemSubtotal.toFixed(2),
      checkoutReady:
        items.length > 0 && items.every((item) => item.available),
    };
  }

  private emptyCart(cartId: string | null) {
    return {
      cartId,
      items: [],
      itemSubtotal: '0.00',
      checkoutReady: false,
    };
  }

  private async withSerializableTransaction<T>(
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        isPrismaErrorCode(error, 'P2002') ||
        isPrismaErrorCode(error, 'P2034')
      ) {
        throw new ConflictException(
          'Cart changed concurrently. Refresh the cart and retry.',
        );
      }

      throw error;
    }
  }
}

function getAvailability(item: CartRecord['items'][number]) {
  if (!item.product.category.isActive) {
    return 'CATEGORY_UNAVAILABLE';
  }
  if (item.product.status !== 'ACTIVE') {
    return 'PRODUCT_UNAVAILABLE';
  }
  if (item.product.stockQuantity.lessThan(item.quantity)) {
    return 'INSUFFICIENT_STOCK';
  }

  return 'AVAILABLE';
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}
