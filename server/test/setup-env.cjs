process.env.NODE_ENV = 'test';
process.env.PORT = '3000';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.CLIENT_APP_URL = 'http://localhost:5173';
process.env.DATABASE_URL =
  'postgresql://test@localhost:5432/vegetable_store_test?schema=public';
process.env.AUTH_ACCESS_TOKEN_SECRET =
  'test-only-secret-that-is-never-used-outside-tests';
process.env.AUTH_COOKIE_SECURE = 'false';
