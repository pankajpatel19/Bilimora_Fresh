import {
  adminProductListSchema,
  createProductSchema,
  publicProductListSchema,
  updateProductImageSchema,
  updateProductSchema,
} from './products.schemas.js';

describe('product request schemas', () => {
  it('accepts supported whole-item units and decimal prices without accepting client stock', () => {
    expect(
      createProductSchema.parse({
        name: 'Fresh spinach',
        categoryId: '00000000-0000-4000-8000-000000000001',
        unit: 'BUNCH',
        unitPrice: '18.50',
      }),
    ).toMatchObject({ unit: 'BUNCH', unitPrice: '18.50' });

    expect(
      createProductSchema.safeParse({
        name: 'Fresh spinach',
        categoryId: '00000000-0000-4000-8000-000000000001',
        unit: 'BUNCH',
        unitPrice: '18.50',
        stockQuantity: '100',
      }).success,
    ).toBe(false);
  });

  it('validates product prices and query price ranges', () => {
    expect(
      createProductSchema.safeParse({
        name: 'Potato',
        categoryId: '00000000-0000-4000-8000-000000000001',
        unit: 'KILOGRAM',
        unitPrice: '0.00',
      }).success,
    ).toBe(false);

    expect(
      publicProductListSchema.safeParse({
        minPrice: '20.00',
        maxPrice: '10.00',
      }).success,
    ).toBe(false);
    expect(
      adminProductListSchema.parse({ status: 'ARCHIVED' }).status,
    ).toBe('ARCHIVED');
  });

  it('requires an image update to change at least one field', () => {
    expect(updateProductImageSchema.safeParse({}).success).toBe(false);
    expect(
      updateProductImageSchema.parse({ sortOrder: 2 }),
    ).toEqual({ sortOrder: 2 });
  });

  it('keeps product units immutable after creation', () => {
    expect(updateProductSchema.safeParse({ unit: 'PIECE' }).success).toBe(
      false,
    );
  });
});
