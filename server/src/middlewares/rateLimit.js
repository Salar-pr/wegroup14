/**
 * Rate limiting (per IP, in-memory store by default).
 *
 * - globalApiLimiter  - coarse protection for the whole API.
 * - loginLimiter      - strict, keyed by IP + national ID to slow bruteforce.
 * - refreshLimiter    - prevents refresh-token hammering.
 *
 * Handlers return the shared error envelope (not express-rate-limit's HTML).
 */
import rateLimit from 'express-rate-limit';
import config from '../config/environment.js';
import { ERROR_CODES } from '../constants/http.js';

const envelope = (message) => (req, res) => {
  res.status(429).json({
    success: false,
    error: { code: ERROR_CODES.RATE_LIMITED, message },
    requestId: req.requestId,
  });
};

export const globalApiLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.max,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: envelope('تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.'),
  skip: () => config.isTest,
});

export const loginLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.loginMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const nationalId = typeof req.body?.nationalId === 'string' ? req.body.nationalId : '';
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return `${ip}:${nationalId}`;
  },
  handler: envelope('تعداد تلاش‌های ورود بیش از حد مجاز است. ۱۵ دقیقه بعد دوباره تلاش کنید.'),
  skip: () => config.isTest,
});

export const refreshLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: Math.max(30, config.rateLimit.loginMax * 5),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: envelope('تعداد درخواست‌های تمدید نشست بیش از حد مجاز است.'),
  skip: () => config.isTest,
});

export default { globalApiLimiter, loginLimiter, refreshLimiter };
