/**
 * Admin domain policies - Single-Manager invariant & self-protection rules.
 *
 * Enforces both at the service/policy layer AND aligns with PostgreSQL's
 * partial unique index `users_single_manager_idx` (`ON users(role) WHERE role = 'MANAGER'`).
 */
import { ROLES } from '../../../constants/roles.js';
import { conflict, forbidden } from '../../../errors/AppError.js';

/**
 * Ensures callers never create a new MANAGER or promote any user to MANAGER.
 */
export function assertNotManagerRoleAssignment(targetRole, { actorId, targetUserId } = {}) {
  if (targetRole === ROLES.MANAGER) {
    if (actorId && targetUserId && actorId === targetUserId) {
      throw forbidden('ارتقای خودکار یا تغییر نقش خود به مدیر مجاز نیست.');
    }
    throw forbidden(
      'ایجاد مدیر جدید یا ارتقای کاربر به نقش مدیر مجاز نیست؛ سامانه فقط یک مدیر یکتا دارد.',
    );
  }
}

/**
 * Prevents the sole system manager from deactivating, deleting, or demoting
 * their own account (which would leave the school without an active manager).
 */
export function assertManagerAccountProtected(targetUser, actorId, operation = 'modify') {
  if (targetUser.role === ROLES.MANAGER) {
    if (operation === 'deactivate' || operation === 'delete') {
      throw conflict('حساب مدیر اصلی مدرسه قابل غیرفعال‌سازی یا حذف نیست.');
    }
    if (operation === 'changeRole') {
      throw forbidden('تغییر نقش مدیر اصلی مدرسه مجاز نیست.');
    }
  }
  if (actorId && targetUser.id === actorId && operation === 'deactivate') {
    throw conflict('شما نمی‌توانید حساب کاربری خودتان را غیرفعال کنید.');
  }
}
