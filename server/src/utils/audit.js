/**
 * Audit trail writer.
 *
 * Callers pass *non-sensitive* metadata only - the logger/DB layer redacts
 * anything that looks like a password, token or hash.
 */
import { prisma } from '../config/database.js';
import logger from './logger.js';

/**
 * @param {object} params
 * @param {import('@prisma/client').AuditAction} params.action
 * @param {string} [params.userId]
 * @param {string} [params.entityType]
 * @param {string} [params.entityId]
 * @param {Record<string, unknown>} [params.metadata]
 * @param {string} [params.ip]
 * @param {string} [params.userAgent]
 */
export async function writeAuditLog({
  action,
  userId,
  entityType,
  entityId,
  metadata,
  ip,
  userAgent,
}) {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        userId: userId ?? null,
        entityType: entityType ?? null,
        entityId: entityId ?? null,
        metadata: metadata ? sanitizeMetadata(metadata) : undefined,
        ip: ip ?? null,
        userAgent: userAgent ?? null,
      },
    });
  } catch (error) {
    // Auditing must never break the request flow.
    logger.error('Failed to write audit log', { action, reason: error?.message });
  }
}

function sanitizeMetadata(metadata) {
  const blocked = /pass|token|secret|hash|authorization|cookie/i;
  return Object.fromEntries(
    Object.entries(metadata).filter(
      ([key, value]) => !blocked.test(key) && value !== undefined && value !== null,
    ),
  );
}

export default writeAuditLog;
