import { z } from 'zod';

const productUnitSchema = z.enum(['KILOGRAM', 'GRAM', 'PIECE', 'BUNCH']);
const productStatusSchema = z.enum(['ACTIVE', 'UNAVAILABLE', 'ARCHIVED']);
const pricePattern = /^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/;
const priceSchema = z
  .string()
  .regex(pricePattern)
  .refine((value) => Number(value) > 0, 'Price must be greater than zero.');
const priceFilterSchema = z.string().regex(pricePattern);

export const createProductSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(5000).nullable().optional(),
    categoryId: z.string().uuid(),
    unit: productUnitSchema,
    unitPrice: priceSchema,
  })
  .strict();

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().min(1).max(5000).nullable().optional(),
    categoryId: z.string().uuid().optional(),
    unit: productUnitSchema.optional(),
    unitPrice: priceSchema.optional(),
    status: productStatusSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one product field must be provided.',
  });

const productListFiltersSchema = z
  .object({
    q: z.string().trim().min(1).max(120).optional(),
    categoryId: z.string().uuid().optional(),
    unit: productUnitSchema.optional(),
    minPrice: priceFilterSchema.optional(),
    maxPrice: priceFilterSchema.optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    sortBy: z.enum(['name', 'unitPrice', 'createdAt']).default('name'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  })
  .strict()
  .refine(
    (value) =>
      value.minPrice === undefined ||
      value.maxPrice === undefined ||
      Number(value.minPrice) <= Number(value.maxPrice),
    { path: ['maxPrice'], message: 'maxPrice must be at least minPrice.' },
  );

export const publicProductListSchema = productListFiltersSchema;
export const adminProductListSchema = productListFiltersSchema.extend({
  status: productStatusSchema.optional(),
});

export const createProductImageSchema = z
  .object({
    publicId: z.string().trim().min(1).max(255),
    altText: z.string().trim().min(1).max(250).nullable().optional(),
    sortOrder: z.number().int().min(0).max(999).default(0),
  })
  .strict();

export const updateProductImageSchema = z
  .object({
    altText: z.string().trim().min(1).max(250).nullable().optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one image field must be provided.',
  });

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type PublicProductListQuery = z.infer<typeof publicProductListSchema>;
export type AdminProductListQuery = z.infer<typeof adminProductListSchema>;
export type CreateProductImageInput = z.infer<typeof createProductImageSchema>;
export type UpdateProductImageInput = z.infer<typeof updateProductImageSchema>;
