/**
 * Shared Prisma client (single instance per process) + transaction helpers.
 *
 * Import `prisma` instead of instantiating `PrismaClient` anywhere else so the
 * connection pool stays under control and hot reloads do not leak clients.
 */
import { PrismaClient } from '@prisma/client';
import config from './environment.js';

const globalForPrisma = globalThis;

function createClient() {
  return new PrismaClient({
    datasources: { db: { url: config.databaseUrl } },
    log: config.isDevelopment ? ['warn', 'error'] : ['error'],
    errorFormat: config.isProduction ? 'minimal' : 'pretty',
  });
}

/** @type {PrismaClient} */
export const prisma = globalForPrisma.__schoolPrisma ?? createClient();

// Reuse the client across `node --watch` restarts in development.
if (!config.isProduction) {
  globalForPrisma.__schoolPrisma = prisma;
}

/** Verifies the database connection; used by the readiness probe and boot. */
export async function connectDatabase() {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;
}

export async function disconnectDatabase() {
  await prisma.$disconnect();
}

/**
 * Runs `callback` inside a single interactive transaction.
 * Use this for every multi-step write (e.g. student + parent link + payment).
 *
 * @template T
 * @param {(tx: import('@prisma/client').Prisma.TransactionClient) => Promise<T>} callback
 * @param {{ timeout?: number, maxWait?: number }} [options]
 * @returns {Promise<T>}
 */
export async function withTransaction(callback, options = {}) {
  return prisma.$transaction(callback, {
    timeout: options.timeout ?? 10_000,
    maxWait: options.maxWait ?? 5_000,
  });
}

export default prisma;
