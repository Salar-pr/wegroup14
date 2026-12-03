/**
 * Authentication routes — owned by TASK 01.
 *
 *   POST /api/auth/login            national ID + password (rate limited)
 *   POST /api/auth/refresh          rotates the refresh cookie
 *   POST /api/auth/logout           revokes the session
 *   POST /api/auth/change-password  first-login + normal change
 *   GET  /api/auth/me               current user
 *
 * Every response uses the shared envelope from `utils/response.js`.
 */
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import { loginLimiter, refreshLimiter } from '../middlewares/rateLimit.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { unauthorized } from '../errors/AppError.js';
import { ERROR_CODES } from '../constants/http.js';
import { getUserAgent } from '../utils/requestContext.js';
import {
  changePassword,
  clearRefreshCookie,
  getCurrentUser,
  loginUser,
  logoutUser,
  readRefreshCookie,
  rotateRefreshToken,
  setRefreshCookie,
} from '../services/auth.service.js';

/* ───────────────────────────── Schemas ───────────────────────────── */

/** Iranian national ID: exactly 10 digits (synthetic in this project). */
const nationalIdSchema = z
  .string({ required_error: 'شناسه ملی الزامی است.' })
  .trim()
  .regex(/^[0-9]{10}$/, 'شناسه ملی باید ۱۰ رقم باشد.');

const passwordSchema = z
  .string({ required_error: 'گذرواژه الزامی است.' })
  .min(1, 'گذرواژه الزامی است.')
  .max(72, 'گذرواژه حداکثر ۷۲ کاراکتر است.');

export const loginSchema = z.object({
  nationalId: nationalIdSchema,
  password: passwordSchema,
});

export const changePasswordSchema = z
  .object({
    currentPassword: passwordSchema,
    newPassword: z
      .string({ required_error: 'گذرواژه جدید الزامی است.' })
      .min(8, 'گذرواژه جدید باید حداقل ۸ کاراکتر باشد.')
      .max(72, 'گذرواژه جدید حداکثر ۷۲ کاراکتر است.')
      .regex(/[A-Za-z\u0600-\u06FF]/, 'گذرواژه جدید باید حداقل یک حرف داشته باشد.')
      .regex(/[0-9]/, 'گذرواژه جدید باید حداقل یک رقم داشته باشد.'),
    confirmPassword: z.string().optional(),
  })
  .refine(
    (value) => !value.confirmPassword || value.confirmPassword === value.newPassword,
    { message: 'تکرار گذرواژه با گذرواژه جدید یکسان نیست.', path: ['confirmPassword'] },
  );

/* ───────────────────────────── Router ───────────────────────────── */

export const authRouter = Router();

/**
 * POST /api/auth/login
 * Body: { nationalId, password }
 */
authRouter.post(
  '/login',
  loginLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const { nationalId, password } = req.body;
    const { user, tokens } = await loginUser({
      nationalId,
      password,
      ip: req.clientIp,
      userAgent: getUserAgent(req),
    });

    setRefreshCookie(res, tokens.refreshToken);

    return sendSuccess(res, {
      user,
      accessToken: tokens.accessToken,
      accessTokenExpiresIn: tokens.accessTokenExpiresIn,
      // The client must redirect to the password-change screen while this is true.
      mustChangePassword: user.mustChangePassword,
    });
  }),
);

/**
 * POST /api/auth/refresh
 * Reads the HttpOnly cookie; returns a new access token and rotates the cookie.
 */
authRouter.post(
  '/refresh',
  refreshLimiter,
  asyncHandler(async (req, res) => {
    const rawToken = readRefreshCookie(req);
    if (!rawToken) {
      throw unauthorized('نشست شما یافت نشد؛ دوباره وارد شوید.', ERROR_CODES.REFRESH_TOKEN_INVALID);
    }

    const { user, tokens } = await rotateRefreshToken({
      rawToken,
      ip: req.clientIp,
      userAgent: getUserAgent(req),
    });

    setRefreshCookie(res, tokens.refreshToken);

    return sendSuccess(res, {
      user,
      accessToken: tokens.accessToken,
      accessTokenExpiresIn: tokens.accessTokenExpiresIn,
      mustChangePassword: user.mustChangePassword,
    });
  }),
);

/**
 * POST /api/auth/logout
 * Works with or without a valid access token (cookie is always cleared).
 */
authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const rawToken = readRefreshCookie(req);
    await logoutUser({
      rawToken,
      userId: req.auth?.userId,
      ip: req.clientIp,
      userAgent: getUserAgent(req),
    });
    clearRefreshCookie(res);
    return sendSuccess(res, { loggedOut: true });
  }),
);

/**
 * POST /api/auth/change-password
 * Requires a valid access token — but is allowed while mustChangePassword is true.
 */
authRouter.post(
  '/change-password',
  authenticate,
  validate({ body: changePasswordSchema }),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const { user, tokens } = await changePassword({
      userId: req.auth.userId,
      currentPassword,
      newPassword,
      ip: req.clientIp,
      userAgent: getUserAgent(req),
    });

    // Fresh session for the new password.
    setRefreshCookie(res, tokens.refreshToken);

    return sendSuccess(res, {
      user,
      accessToken: tokens.accessToken,
      accessTokenExpiresIn: tokens.accessTokenExpiresIn,
      mustChangePassword: user.mustChangePassword,
    });
  }),
);

/**
 * GET /api/auth/me
 * Works right after login even when a password change is still pending.
 */
authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req.auth.userId);
    return sendSuccess(res, { user });
  }),
);

export default authRouter;
