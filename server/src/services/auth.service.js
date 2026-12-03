/**
 * Authentication service — the single place that touches credentials.
 *
 * Security notes
 *  • Passwords: bcrypt only, never logged, never returned.
 *  • Access token: short-lived JWT (default 15m).
 *  • Refresh token: opaque 48-byte random value in an HttpOnly cookie; only its
 *    SHA-256 hash is stored. Every refresh rotates the token (old one revoked)
 *    inside one transaction, and reuse of an already-rotated token revokes the
 *    whole rotation family (theft detection).
 *  • `mustChangePassword` is enforced by middleware so an account still using
 *    its national-ID password cannot reach any other endpoint.
 */
import { prisma, withTransaction } from '../config/database.js';
import config from '../config/environment.js';
import { AppError, forbidden, unauthorized } from '../errors/AppError.js';
import { ERROR_CODES, HTTP_STATUS } from '../constants/http.js';
import { assertPasswordPolicy, hashPassword, truncateForBcrypt, verifyPassword } from '../utils/password.js';
import {
  generateRefreshToken,
  hashToken,
  newTokenFamilyId,
  refreshTokenExpiry,
  signAccessToken,
} from '../utils/tokens.js';
import { writeAuditLog } from '../utils/audit.js';
import logger from '../utils/logger.js';

/* ─────────────────────────── Public user shape ─────────────────────────── */

/**
 * The only user representation that ever leaves the API.
 * No password hash, no tokens, no internal flags beyond mustChangePassword.
 */
export function toPublicUser(user) {
  return {
    id: user.id,
    nationalId: user.nationalId,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName: `${user.firstName} ${user.lastName}`.trim(),
    role: user.role,
    email: user.email ?? null,
    phone: user.phone ?? null,
    mustChangePassword: user.mustChangePassword,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ?? null,
  };
}

/* ─────────────────────────── Cookie helpers ─────────────────────────── */

export function refreshCookieOptions() {
  const { name: _name, ...options } = config.cookie;
  return options;
}

export function setRefreshCookie(res, rawToken) {
  res.cookie(config.cookie.name, rawToken, refreshCookieOptions());
}

export function clearRefreshCookie(res) {
  const { maxAge: _maxAge, ...rest } = refreshCookieOptions();
  res.clearCookie(config.cookie.name, rest);
}

export function readRefreshCookie(req) {
  return req.cookies?.[config.cookie.name] ?? null;
}

/* ─────────────────────────── Token issuing ─────────────────────────── */

/**
 * Issues a fresh access token + refresh token pair and persists the refresh hash.
 * Must be called inside the caller's transaction when rotating.
 *
 * @param {object} params
 * @param {import('@prisma/client').User} params.user
 * @param {string} [params.familyId]
 * @param {string} [params.replacedFromId]
 * @param {string} [params.ip]
 * @param {string} [params.userAgent]
 * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
 */
async function issueTokenPair(
  { user, familyId, replacedFromId, ip, userAgent },
  tx = prisma,
) {
  const rawRefreshToken = generateRefreshToken();
  const tokenHash = hashToken(rawRefreshToken);
  const expiresAt = refreshTokenExpiry();

  const created = await tx.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      familyId: familyId ?? newTokenFamilyId(),
      expiresAt,
      createdByIp: ip ?? null,
      userAgent: userAgent ?? null,
    },
    select: { id: true },
  });

  if (replacedFromId) {
    await tx.refreshToken.update({
      where: { id: replacedFromId },
      data: { replacedById: created.id, revokedAt: new Date() },
    });
  }

  return {
    accessToken: signAccessToken({
      id: user.id,
      role: user.role,
      passwordChangedAt: user.passwordChangedAt ?? null,
    }),
    accessTokenExpiresIn: config.jwt.accessTtl,
    refreshToken: rawRefreshToken,
    refreshTokenExpiresAt: expiresAt,
  };
}

/* ─────────────────────────── Login ─────────────────────────── */

/**
 * @param {{ nationalId: string, password: string, ip?: string, userAgent?: string }} params
 */
export async function loginUser({ nationalId, password, ip, userAgent }) {
  const user = await prisma.user.findFirst({
    where: { nationalId, deletedAt: null },
  });

  // Same error for "unknown national id" and "wrong password" (no user enumeration).
  if (!user || !user.isActive) {
    await writeAuditLog({
      action: 'LOGIN_FAILED',
      userId: user?.id,
      metadata: { nationalIdLength: nationalId.length },
      ip,
      userAgent,
    });
    throw new AppError('شناسه ملی یا گذرواژه نادرست است.', {
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      code: ERROR_CODES.INVALID_CREDENTIALS,
    });
  }

  const passwordMatches = await verifyPassword(
    truncateForBcrypt(password),
    user.passwordHash,
  );

  if (!passwordMatches) {
    await writeAuditLog({
      action: 'LOGIN_FAILED',
      userId: user.id,
      metadata: { reason: 'bad_password' },
      ip,
      userAgent,
    });
    throw new AppError('شناسه ملی یا گذرواژه نادرست است.', {
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      code: ERROR_CODES.INVALID_CREDENTIALS,
    });
  }

  const { tokens, updatedUser } = await withTransaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    const pair = await issueTokenPair({ user, ip, userAgent }, tx);
    return { tokens: pair, updatedUser: updated };
  });

  await writeAuditLog({
    action: 'LOGIN_SUCCESS',
    userId: user.id,
    metadata: { role: user.role, mustChangePassword: user.mustChangePassword },
    ip,
    userAgent,
  });

  return { user: toPublicUser(updatedUser), tokens };
}

/* ─────────────────────────── Refresh rotation ─────────────────────────── */

/**
 * Rotates a refresh token.
 *
 * @param {{ rawToken: string, ip?: string, userAgent?: string }} params
 */
export async function rotateRefreshToken({ rawToken, ip, userAgent }) {
  const tokenHash = hashToken(rawToken);

  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          nationalId: true,
          firstName: true,
          lastName: true,
          role: true,
          email: true,
          phone: true,
          isActive: true,
          deletedAt: true,
          mustChangePassword: true,
          lastLoginAt: true,
        },
      },
    },
  });

  const invalid = () => {
    throw new AppError('نشست شما معتبر نیست؛ دوباره وارد شوید.', {
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      code: ERROR_CODES.REFRESH_TOKEN_INVALID,
    });
  };

  if (!stored) invalid();

  // Reuse detection: a revoked token that still gets presented means either a
  // replay attack or a stolen cookie — kill the entire family.
  if (stored.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: stored.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog({
      action: 'TOKEN_REUSE_DETECTED',
      userId: stored.userId,
      metadata: { familyId: stored.familyId },
      ip,
      userAgent,
    });
    throw new AppError('نشست شما باطل شده است؛ دوباره وارد شوید.', {
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      code: ERROR_CODES.REFRESH_TOKEN_REUSED,
    });
  }

  if (stored.expiresAt.getTime() <= Date.now()) {
    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    invalid();
  }

  if (!stored.user || stored.user.deletedAt || !stored.user.isActive) {
    invalid();
  }

  const tokens = await withTransaction(async (tx) => {
    const pair = await issueTokenPair(
      { user: stored.user, familyId: stored.familyId, replacedFromId: stored.id, ip, userAgent },
      tx,
    );
    return pair;
  });

  await writeAuditLog({
    action: 'TOKEN_REFRESH',
    userId: stored.userId,
    metadata: { familyId: stored.familyId },
    ip,
    userAgent,
  });

  return { user: toPublicUser(stored.user), tokens };
}

/* ─────────────────────────── Logout ─────────────────────────── */

/** Revokes the presented refresh token (and clears the cookie on the response). */
export async function logoutUser({ rawToken, userId, ip, userAgent }) {
  if (rawToken) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  await writeAuditLog({ action: 'LOGOUT', userId, ip, userAgent });
  return true;
}

/** Revokes every refresh token of a user (used by password change / admin action). */
export async function revokeAllUserTokens(userId) {
  return prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/* ─────────────────────────── Change password ─────────────────────────── */

/**
 * Changes the password of the authenticated user.
 * Requires the current password, enforces the policy, clears the
 * `mustChangePassword` flag, revokes all previous sessions and issues a new
 * token pair so the caller stays signed in.
 */
export async function changePassword({
  userId,
  currentPassword,
  newPassword,
  ip,
  userAgent,
}) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw unauthorized('کاربر یافت نشد.', ERROR_CODES.UNAUTHORIZED);

  const currentMatches = await verifyPassword(
    truncateForBcrypt(currentPassword),
    user.passwordHash,
  );
  if (!currentMatches) {
    throw forbidden('گذرواژه فعلی نادرست است.');
  }

  if (currentPassword === newPassword) {
    throw new AppError('گذرواژه جدید باید با گذرواژه فعلی متفاوت باشد.', {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: ERROR_CODES.PASSWORD_POLICY_VIOLATION,
    });
  }

  assertPasswordPolicy(newPassword, { nationalId: user.nationalId });

  const passwordHash = await hashPassword(truncateForBcrypt(newPassword));

  const { updatedUser, tokens } = await withTransaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
      },
    });

    // Every existing session dies with the old password.
    await tx.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    const pair = await issueTokenPair({ user: updated, ip, userAgent }, tx);
    return { updatedUser: updated, tokens: pair };
  });

  await writeAuditLog({
    action: 'PASSWORD_CHANGED',
    userId: user.id,
    metadata: { forced: user.mustChangePassword },
    ip,
    userAgent,
  });

  logger.info('Password changed', { userId: user.id, forced: user.mustChangePassword });

  return { user: toPublicUser(updatedUser), tokens };
}

/* ─────────────────────────── Current user ─────────────────────────── */

/** Returns the authenticated user with role-specific profile summary. */
export async function getCurrentUser(userId) {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    include: {
      studentProfile: {
        select: {
          id: true,
          studentCode: true,
          gradeLevel: true,
          fieldOfStudy: true,
          enrollmentStatus: true,
          classroom: { select: { id: true, name: true } },
        },
      },
      teacherProfile: {
        select: {
          id: true,
          employeeCode: true,
          specialty: true,
          status: true,
          assignments: {
            select: {
              classroom: { select: { id: true, name: true } },
              subject: { select: { id: true, name: true } },
            },
          },
        },
      },
      parentProfile: {
        select: {
          id: true,
          occupation: true,
          children: {
            select: {
              relation: true,
              isPrimary: true,
              studentProfile: {
                select: {
                  id: true,
                  studentCode: true,
                  gradeLevel: true,
                  classroom: { select: { id: true, name: true } },
                  user: { select: { firstName: true, lastName: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!user) throw unauthorized('کاربر یافت نشد.', ERROR_CODES.UNAUTHORIZED);

  return {
    ...toPublicUser(user),
    profile: {
      student: user.studentProfile ?? null,
      teacher: user.teacherProfile ?? null,
      parent: user.parentProfile ?? null,
    },
  };
}

export default {
  loginUser,
  rotateRefreshToken,
  logoutUser,
  changePassword,
  getCurrentUser,
  revokeAllUserTokens,
  setRefreshCookie,
  clearRefreshCookie,
  readRefreshCookie,
  toPublicUser,
};
