import { z } from 'zod';

const stockDeltaPattern = /^-?(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/;

export const adjustStockSchema = z
  .object({
    delta: z
      .string()
      .trim()
      .regex(stockDeltaPattern)
      .refine((value) => Number(value) !== 0, 'delta must not be zero.'),
  })
  .strict();

export type AdjustStockInput = z.infer<typeof adjustStockSchema>;
