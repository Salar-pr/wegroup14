/**
 * Vitest global setup.
 *
 * Runs BEFORE any test (and before the app modules are imported) so that the
 * application configuration points at the *test* database, never the dev one.
 */
import 'dotenv/config';

process.env.NODE_ENV = 'test';

if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

// Deterministic, cheap bcrypt cost for tests (policy minimum is 10).
process.env.BCRYPT_SALT_ROUNDS = '10';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ?? 'test-only-secret-0123456789-abcdefghijklmnopqrstuvwxyz';
