import { validateEnvironment } from './env.validation.js';

const validEnvironment = {
  NODE_ENV: 'development',
  PORT: '3000',
  CORS_ORIGINS: 'http://localhost:5173',
  CLIENT_APP_URL: 'http://localhost:5173',
  DATABASE_URL:
    'postgresql://store@localhost:5432/vegetable_store?schema=public',
  AUTH_ACCESS_TOKEN_SECRET:
    'a-random-local-secret-that-is-long-enough-for-tests',
};

describe('validateEnvironment', () => {
  it('accepts explicit development origins and supplies safe defaults', () => {
    const config = validateEnvironment(validEnvironment);

    expect(config.AUTH_COOKIE_SECURE).toBe(false);
    expect(config.AUTH_COOKIE_SAME_SITE).toBe('lax');
    expect(config.AUTH_ACCESS_TOKEN_TTL_SECONDS).toBe(900);
  });

  it('rejects wildcard CORS and origins that are not exact origins', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        CORS_ORIGINS: '*',
      }),
    ).toThrow('CORS_ORIGINS');

    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        CORS_ORIGINS: 'http://localhost:5173/store',
      }),
    ).toThrow('CORS_ORIGINS');
  });

  it('requires secure cookies and complete SMTP configuration in production', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        NODE_ENV: 'production',
        SMTP_HOST: 'smtp.example.com',
        SMTP_FROM: 'store@example.com',
      }),
    ).toThrow('AUTH_COOKIE_SECURE');

    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        SMTP_USER: 'mailer',
      }),
    ).toThrow('SMTP_PASSWORD');
  });

  it('rejects the example JWT secret placeholder', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        AUTH_ACCESS_TOKEN_SECRET:
          'REPLACE_WITH_A_RANDOM_SECRET_AT_LEAST_32_CHARACTERS',
      }),
    ).toThrow('AUTH_ACCESS_TOKEN_SECRET');
  });

  it('requires all Cloudinary settings when image storage is enabled', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        CLOUDINARY_CLOUD_NAME: 'test-cloud',
      }),
    ).toThrow('CLOUDINARY_CLOUD_NAME');

    expect(
      validateEnvironment({
        ...validEnvironment,
        CLOUDINARY_CLOUD_NAME: 'test-cloud',
        CLOUDINARY_API_KEY: 'test-api-key',
        CLOUDINARY_API_SECRET: 'test-api-secret',
        CLOUDINARY_UPLOAD_PRESET: 'signed-product-images',
      }).CLOUDINARY_UPLOAD_PRESET,
    ).toBe('signed-product-images');
  });
});
