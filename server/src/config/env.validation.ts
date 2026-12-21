import { z } from 'zod';

const optionalBoolean = z.preprocess((value) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean().optional());

const optionalEnvironmentString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    CORS_ORIGINS: z.string().min(1),
    DATABASE_URL: z
      .string()
      .url()
      .refine(
        (value) =>
          value.startsWith('postgresql://') || value.startsWith('postgres://'),
      ),
    AUTH_ACCESS_TOKEN_SECRET: z
      .string()
      .min(32)
      .refine((value) => !value.includes('REPLACE_WITH'), {
        message: 'Replace the example secret with a random value.',
      }),
    AUTH_ACCESS_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(3600)
      .default(900),
    AUTH_REFRESH_TOKEN_TTL_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(90)
      .default(30),
    AUTH_PASSWORD_RESET_TOKEN_TTL_MINUTES: z.coerce
      .number()
      .int()
      .min(5)
      .max(60)
      .default(30),
    AUTH_ISSUER: z.string().min(1).default('bilimora-fresh'),
    AUTH_AUDIENCE: z.string().min(1).default('bilimora-fresh-client'),
    AUTH_COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),
    AUTH_COOKIE_SECURE: optionalBoolean,
    CLIENT_APP_URL: z.string().url(),
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: optionalBoolean,
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_FROM: z.string().min(1).optional(),
    CLOUDINARY_CLOUD_NAME: optionalEnvironmentString,
    CLOUDINARY_API_KEY: optionalEnvironmentString,
    CLOUDINARY_API_SECRET: optionalEnvironmentString,
    CLOUDINARY_UPLOAD_PRESET: optionalEnvironmentString,
  })
  .superRefine((values, context) => {
    const origins = values.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);

    if (
      origins.length === 0 ||
      origins.includes('*') ||
      origins.some((origin) => {
        try {
          return new URL(origin).origin !== origin;
        } catch {
          return true;
        }
      })
    ) {
      context.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message:
          'Must contain comma-separated exact origins; wildcard and paths are not allowed.',
      });
    }

    let clientOrigin: string | undefined;
    try {
      clientOrigin = new URL(values.CLIENT_APP_URL).origin;
    } catch {
      clientOrigin = undefined;
    }

    if (clientOrigin && !origins.includes(clientOrigin)) {
      context.addIssue({
        code: 'custom',
        path: ['CLIENT_APP_URL'],
        message: 'CLIENT_APP_URL origin must be included in CORS_ORIGINS.',
      });
    }

    if (
      values.NODE_ENV === 'production' &&
      values.AUTH_COOKIE_SECURE !== true
    ) {
      context.addIssue({
        code: 'custom',
        path: ['AUTH_COOKIE_SECURE'],
        message: 'Must be true in production.',
      });
    }

    if (
      values.AUTH_COOKIE_SAME_SITE === 'none' &&
      values.AUTH_COOKIE_SECURE !== true
    ) {
      context.addIssue({
        code: 'custom',
        path: ['AUTH_COOKIE_SECURE'],
        message: 'Must be true when SameSite is none.',
      });
    }

    if (
      values.NODE_ENV === 'production' &&
      (!values.SMTP_HOST || !values.SMTP_FROM)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['SMTP_HOST'],
        message: 'SMTP_HOST and SMTP_FROM are required in production.',
      });
    }

    if (Boolean(values.SMTP_USER) !== Boolean(values.SMTP_PASSWORD)) {
      context.addIssue({
        code: 'custom',
        path: ['SMTP_PASSWORD'],
        message: 'SMTP_USER and SMTP_PASSWORD must be configured together.',
      });
    }

    const cloudinarySettings = [
      values.CLOUDINARY_CLOUD_NAME,
      values.CLOUDINARY_API_KEY,
      values.CLOUDINARY_API_SECRET,
      values.CLOUDINARY_UPLOAD_PRESET,
    ];
    if (
      cloudinarySettings.some(Boolean) &&
      cloudinarySettings.some((value) => !value)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['CLOUDINARY_CLOUD_NAME'],
        message:
          'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, and CLOUDINARY_UPLOAD_PRESET must be configured together.',
      });
    }
  });

export function validateEnvironment(config: Record<string, unknown>) {
  const result = environmentSchema.safeParse(config);

  if (!result.success) {
    throw new Error(
      `Invalid environment configuration: ${result.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ')}`,
    );
  }

  return {
    ...result.data,
    AUTH_COOKIE_SECURE:
      result.data.AUTH_COOKIE_SECURE ?? result.data.NODE_ENV === 'production',
    SMTP_SECURE: result.data.SMTP_SECURE ?? result.data.SMTP_PORT === 465,
  };
}
