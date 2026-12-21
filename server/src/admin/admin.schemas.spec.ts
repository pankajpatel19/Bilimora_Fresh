import { customerListQuerySchema } from './admin.schemas.js';

describe('customerListQuerySchema', () => {
  it('coerces pagination and active-state filters from query parameters', () => {
    expect(
      customerListQuerySchema.parse({
        isActive: 'false',
        page: '2',
        pageSize: '10',
      }),
    ).toMatchObject({
      isActive: false,
      page: 2,
      pageSize: 10,
    });
  });

  it('rejects invalid filters, excess page size, and unknown query fields', () => {
    expect(customerListQuerySchema.safeParse({ isActive: 'no' }).success).toBe(
      false,
    );
    expect(customerListQuerySchema.safeParse({ pageSize: '101' }).success).toBe(
      false,
    );
    expect(customerListQuerySchema.safeParse({ role: 'ADMIN' }).success).toBe(
      false,
    );
  });
});
