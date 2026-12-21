import { registerSchema, loginSchema } from './auth.schemas.js';

describe('authentication request schemas', () => {
  it('accepts a customer registration payload without a role field', () => {
    const result = registerSchema.safeParse({
      name: '  Customer  ',
      email: 'customer@example.com',
      phone: '9876543210',
      password: 'a-long-customer-password',
      passwordConfirmation: 'a-long-customer-password',
    });

    expect(result.success).toBe(true);
  });

  it('rejects attempts to provide a role during public registration', () => {
    const result = registerSchema.safeParse({
      name: 'Customer',
      email: 'customer@example.com',
      phone: '9876543210',
      password: 'a-long-customer-password',
      passwordConfirmation: 'a-long-customer-password',
      role: 'ADMIN',
    });

    expect(result.success).toBe(false);
  });

  it('rejects mismatched confirmation and weak passwords', () => {
    expect(
      registerSchema.safeParse({
        name: 'Customer',
        email: 'customer@example.com',
        phone: '9876543210',
        password: 'short',
        passwordConfirmation: 'different',
      }).success,
    ).toBe(false);
  });

  it('rejects extra login fields instead of silently ignoring them', () => {
    expect(
      loginSchema.safeParse({
        email: 'customer@example.com',
        password: 'correct horse battery staple',
        role: 'ADMIN',
      }).success,
    ).toBe(false);
  });
});
