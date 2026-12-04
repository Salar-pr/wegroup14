/**
 * `authorize` - centralized role-based access control.
 *
 * Usage:
 *   router.get('/', authenticate, authorize(ROLES.MANAGER), handler)
 *   router.get('/', authenticate, authorize([ROLES.MANAGER, ROLES.TEACHER]), handler)
 *
 * Role checks are ALWAYS enforced here - never trust the frontend.
 */
import { forbidden, unauthorized } from '../errors/AppError.js';
import { ALL_ROLES, ROLE_LABELS } from '../constants/roles.js';

function normalizeRoles(roles) {
  const list = Array.isArray(roles) ? roles : [roles];
  const unknown = list.filter((role) => !ALL_ROLES.includes(role));
  if (unknown.length > 0) {
    throw new TypeError(`authorize() received unknown role(s): ${unknown.join(', ')}`);
  }
  return list;
}

/**
 * @param {string|string[]} roles allowed roles
 */
export function authorize(roles) {
  const allowed = normalizeRoles(roles);

  return function authorizeMiddleware(req, _res, next) {
    if (!req.auth?.userId) {
      return next(unauthorized('ابتدا وارد شوید.', 'UNAUTHORIZED'));
    }
    if (!allowed.includes(req.auth.role)) {
      return next(
        forbidden(
          `این عملیات فقط برای ${allowed.map((role) => ROLE_LABELS[role] ?? role).join(' / ')} مجاز است.`,
        ),
      );
    }
    return next();
  };
}

/** Convenience guards for the four role areas. */
export const managerOnly = authorize('MANAGER');
export const teacherOrManager = authorize(['MANAGER', 'TEACHER']);
export const studentOnly = authorize('STUDENT');
export const parentOnly = authorize('PARENT');

/**
 * Allows the resource owner (same user id) or a manager.
 * @param {(req: import('express').Request) => string|undefined} getOwnerId
 */
export function authorizeOwnerOrManager(getOwnerId) {
  return function ownerOrManagerMiddleware(req, _res, next) {
    if (!req.auth?.userId) return next(unauthorized());
    const ownerId = getOwnerId(req);
    if (req.auth.role === 'MANAGER' || (ownerId && ownerId === req.auth.userId)) {
      return next();
    }
    return next(forbidden('شما فقط به اطلاعات خودتان دسترسی دارید.'));
  };
}

export default authorize;
