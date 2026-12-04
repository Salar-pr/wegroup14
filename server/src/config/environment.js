/**
 * Environment loading + validation (fail fast, never log secrets).
 *
 * Every process that imports the app validates the environment exactly once.
 * Validation errors list the offending variable *names* only - never values.
 */
import 'dotenv/config';
import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PREFIX: z
    .string()
    .default('/api')
    .transform((value) => (value.startsWith('/') ? value : `/${value}`)),

  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine((value) => value.startsWith('postgresql://') || value.startsWith('postgres://'), {
      message: 'DATABASE_URL must be a PostgreSQL connection string',
    }),

  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),

  COOKIE_NAME: z.string().default('sm_refresh_token'),
  COOKIE_SECURE: booleanString.default('false'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),

  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),

  SEED_MANAGER_NATIONAL_ID: z.string().default('0010000001'),
});

const parsed = environmentSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((issue) => `  • ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n');
  // Deliberately no values - only variable names and reasons.
  throw new Error(`Invalid environment configuration:\n${problems}`);
}

const raw = parsed.data;
const isProduction = raw.NODE_ENV === 'production';

if (isProduction && !raw.COOKIE_SECURE) {
  throw new Error('COOKIE_SECURE must be "true" when NODE_ENV=production.');
}

if (isProduction && raw.CORS_ORIGINS.includes('*')) {
  throw new Error('Wildcard CORS origins are not allowed in production.');
}

/**
 * Typed, immutable application configuration.
 * Import this instead of touching `process.env` anywhere else.
 */
export const config = Object.freeze({
  env: raw.NODE_ENV,
  isProduction,
  isTest: raw.NODE_ENV === 'test',
  isDevelopment: raw.NODE_ENV === 'development',
  port: raw.PORT,
  apiPrefix: raw.API_PREFIX,
  databaseUrl: raw.DATABASE_URL,
  corsOrigins: raw.CORS_ORIGINS,
  jwt: Object.freeze({
    accessSecret: raw.JWT_ACCESS_SECRET,
    accessTtl: raw.JWT_ACCESS_TTL,
    refreshTtlDays: raw.JWT_REFRESH_TTL_DAYS,
  }),
  cookie: Object.freeze({
    name: raw.COOKIE_NAME,
    secure: raw.COOKIE_SECURE,
    sameSite: raw.COOKIE_SAME_SITE,
    httpOnly: true,
    path: '/',
    maxAgeMs: raw.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
  }),
  bcryptSaltRounds: raw.BCRYPT_SALT_ROUNDS,
  rateLimit: Object.freeze({
    windowMs: raw.RATE_LIMIT_WINDOW_MS,
    max: raw.RATE_LIMIT_MAX,
    loginMax: raw.LOGIN_RATE_LIMIT_MAX,
  }),
  seed: Object.freeze({
    managerNationalId: raw.SEED_MANAGER_NATIONAL_ID,
  }),
});

export default config;
