import { adjustStockSchema } from './inventory.schemas.js';

describe('adjustStockSchema', () => {
  it('accepts signed decimal adjustments with up to three fractional places', () => {
    expect(adjustStockSchema.parse({ delta: '-2.125' })).toEqual({
      delta: '-2.125',
    });
  });

  it('rejects zero, excessive precision, and client-supplied fields', () => {
    expect(adjustStockSchema.safeParse({ delta: '0' }).success).toBe(false);
    expect(adjustStockSchema.safeParse({ delta: '1.0001' }).success).toBe(
      false,
    );
    expect(
      adjustStockSchema.safeParse({ delta: '1', stockQuantity: '10' }).success,
    ).toBe(false);
  });
});
