import { ConflictException, NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { Prisma } from '../generated/prisma/client.js';
import type { ProductsService } from '../products/products.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CartService } from './cart.service.js';

describe('CartService', () => {
  const userId = '00000000-0000-4000-8000-000000000010';
  const cartId = '00000000-0000-4000-8000-000000000020';
  const productId = '00000000-0000-4000-8000-000000000001';
  const itemId = '00000000-0000-4000-8000-000000000030';

  function makeProduct(
    overrides: Record<string, unknown> = {},
  ) {
    return {
      id: productId,
      name: 'Potato',
      unit: 'KILOGRAM',
      unitPrice: new Prisma.Decimal('20.00'),
      stockQuantity: new Prisma.Decimal('3.000'),
      status: 'ACTIVE',
      category: { isActive: true },
      ...overrides,
    };
  }

  function makeCartSnapshot(
    product = makeProduct(),
    quantity = new Prisma.Decimal('0.500'),
  ) {
    return {
      id: cartId,
      items: [
        {
          id: itemId,
          productId,
          quantity,
          product: {
            ...product,
            images: [{ url: 'https://images.example.test/potato.webp', altText: 'Potato' }],
          },
        },
      ],
    };
  }

  function makeService() {
    const snapshot = makeCartSnapshot();
    const transaction = {
      cart: {
        upsert: jest.fn().mockResolvedValue({ id: cartId }),
        findUnique: jest.fn().mockResolvedValue(snapshot),
      },
      cartItem: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: itemId, quantity: new Prisma.Decimal('0.500') }),
        findFirst: jest.fn().mockResolvedValue({
          id: itemId,
          cartId,
          productId,
        }),
        create: jest.fn().mockResolvedValue(undefined),
        update: jest.fn().mockResolvedValue(undefined),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      cart: {
        findUnique: jest.fn().mockResolvedValue(snapshot),
      },
      $transaction: jest.fn().mockImplementation(
        async (
          operation: (
            transactionClient: Prisma.TransactionClient,
          ) => Promise<unknown>,
        ) =>
          operation(
            transaction as unknown as Prisma.TransactionClient,
          ),
      ),
    };
    const products = {
      findForCart: jest.fn().mockResolvedValue(makeProduct()),
    };

    return {
      prisma,
      transaction,
      products,
      service: new CartService(
        prisma as unknown as PrismaService,
        products as unknown as ProductsService,
      ),
    };
  }

  it('returns current price and stock availability without exposing stock quantity', async () => {
    const { service } = makeService();

    const cart = await service.getCart(userId);

    expect(cart).toMatchObject({
      cartId,
      itemSubtotal: '10.00',
      checkoutReady: true,
      items: [
        {
          id: itemId,
          quantity: '0.500',
          product: { unitPrice: '20.00' },
          lineSubtotal: '10.00',
          availability: 'AVAILABLE',
        },
      ],
    });
    expect(cart.items[0]?.product).not.toHaveProperty('stockQuantity');
  });

  it('reflects a changed product price on the next cart read', async () => {
    const { prisma, service } = makeService();
    prisma.cart.findUnique.mockResolvedValue(
      makeCartSnapshot(makeProduct({ unitPrice: new Prisma.Decimal('22.00') })),
    );

    const cart = await service.getCart(userId);

    expect(cart.items[0]?.product.unitPrice).toBe('22.00');
    expect(cart.itemSubtotal).toBe('11.00');
  });

  it('marks items unavailable when a product is archived or stock has fallen', async () => {
    const { prisma, service } = makeService();
    prisma.cart.findUnique.mockResolvedValue(
      makeCartSnapshot(makeProduct({ status: 'UNAVAILABLE' })),
    );

    const cart = await service.getCart(userId);

    expect(cart.items[0]).toMatchObject({
      available: false,
      availability: 'PRODUCT_UNAVAILABLE',
    });
    expect(cart.checkoutReady).toBe(false);
  });

  it('adds to an existing line using the backend quantity and current stock', async () => {
    const { transaction, service } = makeService();

    await service.addItem(userId, { productId, quantity: '0.250' });

    expect(transaction.cart.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId },
        create: { userId },
      }),
    );
    expect(transaction.cartItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: itemId, cartId },
        data: { quantity: new Prisma.Decimal('0.750') },
      }),
    );
  });

  it('creates a new line when the product is not already in the cart', async () => {
    const { transaction, service } = makeService();
    transaction.cartItem.findUnique.mockResolvedValue(null);

    await service.addItem(userId, { productId, quantity: '1' });

    expect(transaction.cartItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          cartId,
          productId,
          quantity: new Prisma.Decimal('1'),
        },
      }),
    );
  });

  it('rejects adding unavailable products or quantities beyond current stock', async () => {
    const { transaction, products, service } = makeService();
    products.findForCart.mockResolvedValue(
      makeProduct({ category: { isActive: false } }),
    );

    await expect(
      service.addItem(userId, { productId, quantity: '0.5' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.cart.upsert).not.toHaveBeenCalled();

    products.findForCart.mockResolvedValue(
      makeProduct({ stockQuantity: new Prisma.Decimal('0.600') }),
    );
    await expect(
      service.addItem(userId, { productId, quantity: '0.250' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.cartItem.update).not.toHaveBeenCalled();
  });

  it('enforces whole-number units when adding products to the cart', async () => {
    const { products, service } = makeService();
    products.findForCart.mockResolvedValue(makeProduct({ unit: 'BUNCH' }));

    await expect(
      service.addItem(userId, { productId, quantity: '0.5' }),
    ).rejects.toThrow('BUNCH quantities must be whole numbers.');
  });

  it('scopes item updates to the authenticated user cart', async () => {
    const { transaction, service } = makeService();
    transaction.cartItem.findFirst.mockResolvedValue(null);

    await expect(
      service.updateItem(userId, itemId, { quantity: '1' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(transaction.cartItem.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: itemId, cart: { is: { userId } } },
      }),
    );
    expect(transaction.cartItem.update).not.toHaveBeenCalled();
  });

  it('removes items and clears the cart without deleting the cart itself', async () => {
    const { transaction, service } = makeService();

    await service.removeItem(userId, itemId);
    expect(transaction.cartItem.deleteMany).toHaveBeenCalledWith({
      where: { id: itemId, cartId },
    });

    transaction.cartItem.deleteMany.mockClear();
    await service.clearCart(userId);
    expect(transaction.cartItem.deleteMany).toHaveBeenCalledWith({
      where: { cartId },
    });
  });

  it('returns an empty cart for users without one', async () => {
    const { prisma, service } = makeService();
    prisma.cart.findUnique.mockResolvedValue(null);

    await expect(service.getCart(userId)).resolves.toEqual({
      cartId: null,
      items: [],
      itemSubtotal: '0.00',
      checkoutReady: false,
    });
  });

  it('maps serializable write conflicts to an explicit retry response', async () => {
    const { prisma, service } = makeService();
    prisma.$transaction.mockRejectedValue(
      Object.assign(new Error('Serialization failure.'), { code: 'P2034' }),
    );

    await expect(
      service.clearCart(userId),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
