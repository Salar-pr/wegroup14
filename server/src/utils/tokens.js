/**
 * Access + refresh token primitives.
 *
 * Access token  : JWT (HS256), short lived, carries `sub`, `role`, `type`.
 * Refresh token : 48 random bytes, base64url — NEVER a JWT, so it can be
 *                 revoked server-side. Only its SHA-256 hash is persisted.
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import config from '../config/environment.js';
import { AppError } from '../errors/AppError.js';
import { ERROR_CODES, HTTP_STATUS } from '../constants/http.js';

export const ACCESS_TOKEN_TYPE = 'access';

/**
 * @param {{ id: string, role: string, passwordChangedAt?: Date|string|null }} user
 * @returns {string} signed access token
 *
 * `pv` (password version) is the millisecond timestamp of the last password
 * change. Comparing it on every request makes "revoke sessions after a password
 * change" exact instead of racing on whole-second `iat` granularity.
 */
export function signAccessToken(user) {
  const passwordVersion =
    user.passwordChangedAt instanceof Date
      ? user.passwordChangedAt.getTime()
      : user.passwordChangedAt
        ? new Date(user.passwordChangedAt).getTime()
        : 0;

  return jwt.sign(
    { sub: user.id, role: user.role, type: ACCESS_TOKEN_TYPE, pv: passwordVersion },
    config.jwt.accessSecret,
    {
      expiresIn: config.jwt.accessTtl,
      issuer: 'school-management-api',
      audience: 'school-management-client',
    },
  );
}

/**
 * Verifies an access token and returns its payload.
 * Throws 401 AppError with a distinguishing code for expired tokens.
 */
export function verifyAccessToken(token) {
  try {
    const payload = jwt.verify(token, config.jwt.accessSecret, {
      issuer: 'school-management-api',
      audience: 'school-management-client',
    });
    if (typeof payload !== 'object' || payload.type !== ACCESS_TOKEN_TYPE || !payload.sub) {
      throw new AppError('توکن دسترسی نامعتبر است.', {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        code: ERROR_CODES.TOKEN_INVALID,
      });
    }
    return payload;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof jwt.TokenExpiredError) {
      throw new AppError('توکن دسترسی منقضی شده است.', {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        code: ERROR_CODES.TOKEN_EXPIRED,
      });
    }
    throw new AppError('توکن دسترسی نامعتبر است.', {
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      code: ERROR_CODES.TOKEN_INVALID,
    });
  }
}

/** Opaque refresh token (never stored in plaintext). */
export function generateRefreshToken() {
  return crypto.randomBytes(48).toString('base64url');
}

/** Stable SHA-256 hash used as the database lookup key. */
export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** New rotation family id (one per successful login). */
export function newTokenFamilyId() {
  return crypto.randomUUID();
}

/** Absolute expiry date for a fresh refresh token. */
export function refreshTokenExpiry(from = new Date()) {
  return new Date(from.getTime() + config.jwt.refreshTtlDays * 24 * 60 * 60 * 1000);
}

export default {
  signAccessToken,
  verifyAccessToken,
  generateRefreshToken,
  hashToken,
  newTokenFamilyId,
  refreshTokenExpiry,
  ACCESS_TOKEN_TYPE,
};
