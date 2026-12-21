import { z } from 'zod';

export const idempotencyKeySchema = z.string().uuid();

export const checkoutOrderSchema = z
  .object({
    addressId: z.string().uuid(),
    customerNote: z.string().trim().min(1).max(500).nullable().optional(),
  })
  .strict();

export const customerOrdersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const adminOrdersQuerySchema = customerOrdersQuerySchema.extend({
  status: z
    .enum([
      'PENDING',
      'CONFIRMED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED',
    ])
    .optional(),
});

export const updateOrderStatusSchema = z
  .object({
    status: z.enum([
      'CONFIRMED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED',
    ]),
  })
  .strict();

export type CheckoutOrderInput = z.infer<typeof checkoutOrderSchema>;
export type CustomerOrdersQuery = z.infer<typeof customerOrdersQuerySchema>;
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
