import {
  createAddressSchema,
  updateAddressSchema,
  updateProfileSchema,
} from './users.schemas.js';

describe('updateProfileSchema', () => {
  it('trims and accepts a valid name', () => {
    expect(updateProfileSchema.parse({ name: '  Customer Name  ' })).toEqual({
      name: 'Customer Name',
    });
  });

  it('rejects blank names and fields outside the profile update contract', () => {
    expect(updateProfileSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(
      updateProfileSchema.safeParse({ name: 'Customer', role: 'ADMIN' })
        .success,
    ).toBe(false);
  });
});

describe('address schemas', () => {
  const address = {
    recipientName: 'Customer',
    recipientPhone: '9876543210',
    addressLine1: '12 Market Road',
    locality: 'Bilimora',
    city: 'Bilimora',
    state: 'Gujarat',
    postalCode: '396321',
  };

  it('accepts a valid address but rejects client-supplied ownership fields', () => {
    expect(createAddressSchema.safeParse(address).success).toBe(true);
    expect(
      createAddressSchema.safeParse({ ...address, userId: 'another-user' })
        .success,
    ).toBe(false);
  });

  it('requires at least one valid field for an address update', () => {
    expect(updateAddressSchema.safeParse({}).success).toBe(false);
    expect(
      updateAddressSchema.safeParse({ locality: 'Bilimora' }).success,
    ).toBe(true);
  });
});
