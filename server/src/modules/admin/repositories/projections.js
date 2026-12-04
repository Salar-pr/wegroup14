/**
 * Safe Prisma selection projections, pagination & audit wrappers for the Admin module.
 *
 * CRITICAL SECURITY RULE: `passwordHash` and refresh token hashes are NEVER selected or returned.
 */
import { writeAuditLog } from '../../../utils/audit.js';
import { toPrismaPagination } from '../../../utils/pagination.js';
import { buildPaginated } from '../../../utils/response.js';

export const SAFE_USER_SELECT = Object.freeze({
  id: true,
  nationalId: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
});

export const COMPACT_USER_SELECT = Object.freeze({
  id: true,
  nationalId: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  role: true,
  isActive: true,
});

export const SUBJECT_SELECT = Object.freeze({
  id: true,
  name: true,
  code: true,
  weeklyHours: true,
  createdAt: true,
  updatedAt: true,
});

export const CLASSROOM_SUMMARY_SELECT = Object.freeze({
  id: true,
  name: true,
  academicYear: true,
  gradeLevel: true,
  fieldOfStudy: true,
  capacity: true,
  room: true,
  homeroomTeacherId: true,
});

/**
 * Normalizes a Date or YYYY-MM-DD / ISO string to a UTC midnight Date (`@db.Date`).
 * Prevents timezone off-by-one shifts on unique date columns (`attendanceDate`, `dueDate`).
 */
export function toUtcDateOnly(value) {
  if (!value) {
    return new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  }
  if (typeof value === 'string') {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    if (match) {
      return new Date(`${match[1]}T00:00:00.000Z`);
    }
  }
  const d = value instanceof Date ? value : new Date(value);
  return new Date(`${d.toISOString().slice(0, 10)}T00:00:00.000Z`);
}

export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/** Strips any accidental sensitive keys defensively before serialising. */
export function stripSensitiveUserFields(user) {
  if (!user || typeof user !== 'object') return user;
  const copy = { ...user };
  delete copy.passwordHash;
  delete copy.deletedAt;
  return copy;
}

/** Shared `{ skip, take }` adapter built on Task 01's `toPrismaPagination`. */
export function toSkipTake({ page = 1, pageSize = 20, sortBy, sortOrder = 'desc' }) {
  return toPrismaPagination({ page, pageSize, sortBy, sortOrder });
}

/**
 * Produces `{ data, meta }` using Task 01's `buildPaginated(items, total, page, pageSize)`.
 * Controllers pass `result.data` and `result.meta` to `sendSuccess(res, result.data, result.meta)`.
 */
export function paginateResult({ items, totalItems, page = 1, pageSize = 20 }) {
  return buildPaginated(items, totalItems, page, pageSize);
}

/**
 * Writes an audit log entry mapped strictly to Task 01's `AuditAction` enum & `writeAuditLog` signature.
 */
export async function recordAdminAudit({
  actorId,
  action,
  entityType,
  entityId,
  metadata,
  ipAddress,
  userAgent,
}) {
  return writeAuditLog({
    userId: actorId ?? undefined,
    action,
    entityType,
    entityId,
    metadata,
    ip: ipAddress ?? undefined,
    userAgent: userAgent ?? undefined,
  });
}
