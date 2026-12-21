import { z } from 'zod';

const optionalBooleanQuery = z.preprocess((value) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean().optional());

export const customerListQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(120).optional(),
    isActive: optionalBooleanQuery,
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export type CustomerListQuery = z.infer<typeof customerListQuerySchema>;
