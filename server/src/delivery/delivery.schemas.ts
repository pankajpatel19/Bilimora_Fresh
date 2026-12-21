import { z } from 'zod';

export const deliveryStatusSchema = z.enum([
  'ASSIGNED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED',
]);

export const updateDeliveryStatusSchema = z
  .object({
    status: deliveryStatusSchema,
  })
  .strict();

export const adminDeliveriesQuerySchema = z
  .object({
    status: z
      .enum([
        'PENDING',
        'ASSIGNED',
        'OUT_FOR_DELIVERY',
        'DELIVERED',
        'FAILED',
        'CANCELLED',
      ])
      .optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export type UpdateDeliveryStatusInput = z.infer<
  typeof updateDeliveryStatusSchema
>;
export type AdminDeliveriesQuery = z.infer<typeof adminDeliveriesQuerySchema>;
