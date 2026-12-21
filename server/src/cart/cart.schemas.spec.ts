import { addCartItemSchema, updateCartItemSchema } from './cart.schemas.js';

describe('cart request schemas', () => {
  const productId = '00000000-0000-4000-8000-000000000001';

  it('accepts decimal quantities but rejects client-provided prices', () => {
    expect(
      addCartItemSchema.parse({ productId, quantity: '0.250' }),
    ).toEqual({ productId, quantity: '0.250' });
    expect(
      addCartItemSchema.safeParse({
        productId,
        quantity: '0.250',
        unitPrice: '1.00',
      }).success,
    ).toBe(false);
  });

  it('rejects zero, excessive precision, and invalid quantity updates', () => {
    expect(
      updateCartItemSchema.safeParse({ quantity: '0.000' }).success,
    ).toBe(false);
    expect(
      updateCartItemSchema.safeParse({ quantity: '0.0001' }).success,
    ).toBe(false);
    expect(
      updateCartItemSchema.safeParse({
        quantity: '1',
        productId,
      }).success,
    ).toBe(false);
  });
});
