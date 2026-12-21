import {
  createCategorySchema,
  updateCategorySchema,
} from './categories.schemas.js';

describe('category schemas', () => {
  it('accepts a valid category', () => {
    expect(
      createCategorySchema.safeParse({
        name: '  Leafy Greens ',
        slug: 'leafy-greens',
        description: 'Fresh greens.',
      }).success,
    ).toBe(true);
  });

  it('rejects malformed slugs and client-controlled fields', () => {
    expect(
      createCategorySchema.safeParse({
        name: 'Leafy Greens',
        slug: 'Leafy Greens',
      }).success,
    ).toBe(false);
    expect(
      createCategorySchema.safeParse({
        name: 'Leafy Greens',
        slug: 'leafy-greens',
        id: '00000000-0000-4000-8000-000000000001',
      }).success,
    ).toBe(false);
  });

  it('requires at least one valid update field', () => {
    expect(updateCategorySchema.safeParse({}).success).toBe(false);
    expect(updateCategorySchema.safeParse({ isActive: false }).success).toBe(
      true,
    );
    expect(updateCategorySchema.safeParse({ isActive: 'false' }).success).toBe(
      false,
    );
  });
});
