/**
 * `authenticate` — verifies the Bearer access token and attaches `req.auth`.
 *
 * Attached contract (used by every downstream router):
 *   req.auth = { userId, role, mustChangePassword, token }
 *
 * The user is re-read from the database on each request so that deactivation,
 * role changes and password resets take effect immediately instead of waiting
 * for the access token to expire.
 */
import { prisma } from '../config/database.js';
import { passwordChangeRequired, unauthorized } from '../errors/AppError.js';
import { ERROR_CODES } from '../constants/http.js';
import { verifyAccessToken } from '../utils/tokens.js';
import asyncHandler from '../utils/asyncHandler.js';

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (!/^Bearer$/i.test(scheme ?? '') || !token) return null;
  return token.trim();
}

export const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    throw unauthorized('توکن دسترسی ارسال نشده است.', ERROR_CODES.UNAUTHORIZED);
  }

  const payload = verifyAccessToken(token);

  const user = await prisma.user.findFirst({
    where: { id: payload.sub, deletedAt: null },
    select: {
      id: true,
      role: true,
      isActive: true,
      mustChangePassword: true,
      passwordChangedAt: true,
      firstName: true,
      lastName: true,
      nationalId: true,
    },
  });

  if (!user) throw unauthorized('کاربر این توکن دیگر موجود نیست.', ERROR_CODES.UNAUTHORIZED);
  if (!user.isActive) throw unauthorized('حساب کاربری غیرفعال شده است.', ERROR_CODES.UNAUTHORIZED);

  // Password changed after this token was minted → the session is stale.
  const currentPasswordVersion = user.passwordChangedAt?.getTime() ?? 0;
  const tokenPasswordVersion = typeof payload.pv === 'number' ? payload.pv : 0;
  if (tokenPasswordVersion !== currentPasswordVersion) {
    throw unauthorized('نشست شما منقضی شده است؛ دوباره وارد شوید.', ERROR_CODES.TOKEN_EXPIRED);
  }

  req.auth = {
    userId: user.id,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    name: `${user.firstName} ${user.lastName}`.trim(),
  };
  req.user = req.auth;

  next();
});

/**
 * Blocks every authenticated endpoint except password change / me / logout while
 * the account still uses its initial (national-ID) password.
 */
export function requirePasswordChanged(req, _res, next) {
  if (req.auth?.mustChangePassword) {
    return next(passwordChangeRequired());
  }
  return next();
}

/** `authenticate` + mandatory password change, in one call. */
export const authenticateStrict = [authenticate, requirePasswordChanged];

export default authenticate;
