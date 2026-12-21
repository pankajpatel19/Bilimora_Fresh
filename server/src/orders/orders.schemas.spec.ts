import {
  adminOrdersQuerySchema,
  checkoutOrderSchema,
  customerOrdersQuerySchema,
  idempotencyKeySchema,
  updateOrderStatusSchema,
} from './orders.schemas.js';

describe('order request schemas', () => {
  it('accepts a saved address and optional customer note without payment fields', () => {
    expect(
      checkoutOrderSchema.parse({
        addressId: '00000000-0000-4000-8000-000000000001',
        customerNote: 'Please call on arrival.',
      }),
    ).toEqual({
      addressId: '00000000-0000-4000-8000-000000000001',
      customerNote: 'Please call on arrival.',
    });

    expect(
      checkoutOrderSchema.safeParse({
        addressId: '00000000-0000-4000-8000-000000000001',
        total: '1.00',
      }).success,
    ).toBe(false);
  });

  it('requires UUID idempotency keys and validates pagination and statuses', () => {
    expect(
      idempotencyKeySchema.safeParse('00000000-0000-4000-8000-000000000001')
        .success,
    ).toBe(true);
    expect(idempotencyKeySchema.safeParse('not-a-uuid').success).toBe(false);
    expect(customerOrdersQuerySchema.parse({ page: '2' })).toMatchObject({
      page: 2,
      pageSize: 20,
    });
    expect(
      adminOrdersQuerySchema.safeParse({ status: 'UNKNOWN' }).success,
    ).toBe(false);
    expect(
      updateOrderStatusSchema.safeParse({ status: 'PENDING' }).success,
    ).toBe(false);
  });
});
