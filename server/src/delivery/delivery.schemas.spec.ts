import {
  adminDeliveriesQuerySchema,
  updateDeliveryStatusSchema,
} from './delivery.schemas.js';

describe('delivery request schemas', () => {
  it('validates pagination and only admin-manageable delivery states', () => {
    expect(updateDeliveryStatusSchema.parse({ status: 'ASSIGNED' })).toEqual({
      status: 'ASSIGNED',
    });
    expect(
      updateDeliveryStatusSchema.safeParse({ status: 'CANCELLED' }).success,
    ).toBe(false);
    expect(
      adminDeliveriesQuerySchema.parse({ status: 'FAILED', page: '2' }),
    ).toMatchObject({ status: 'FAILED', page: 2, pageSize: 20 });
  });
});
