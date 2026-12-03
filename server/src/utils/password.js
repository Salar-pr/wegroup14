/**
 * Password hashing + policy.
 *
 * • bcrypt with a configurable cost (default 12).
 * • Plaintext passwords never leave this module: no logging, no returns.
 * • Policy: ≥ 8 characters, at least one letter and one digit, and it may not
 *   equal the user's national ID (the initial password).
 */
import bcrypt from 'bcrypt';
import config from '../config/environment.js';
import { AppError } from '../errors/AppError.js';
import { ERROR_CODES, HTTP_STATUS } from '../constants/http.js';

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 72; // bcrypt truncates at 72 bytes

/** @param {string} plainPassword */
export async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, config.bcryptSaltRounds);
}

/**
 * Constant-time-ish verification (bcrypt does the comparison internally).
 * Returns `false` instead of throwing when the hash is missing/malformed.
 */
export async function verifyPassword(plainPassword, passwordHash) {
  if (typeof plainPassword !== 'string' || typeof passwordHash !== 'string') return false;
  try {
    return await bcrypt.compare(plainPassword, passwordHash);
  } catch {
    return false;
  }
}

/** bcrypt only looks at the first 72 bytes. */
export function truncateForBcrypt(password) {
  return Buffer.from(password, 'utf8').subarray(0, PASSWORD_MAX_LENGTH).toString('utf8');
}

/**
 * Enforces the password policy and throws a 422 AppError when it fails.
 * @param {string} password
 * @param {{ nationalId?: string }} [context]
 */
export function assertPasswordPolicy(password, context = {}) {
  const problems = [];

  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    problems.push(`گذرواژه باید حداقل ${PASSWORD_MIN_LENGTH} کاراکتر باشد.`);
  }
  if (typeof password === 'string' && password.length > PASSWORD_MAX_LENGTH) {
    problems.push(`گذرواژه نباید بیشتر از ${PASSWORD_MAX_LENGTH} کاراکتر باشد.`);
  }
  if (typeof password === 'string' && !/[A-Za-z\u0600-\u06FF]/.test(password)) {
    problems.push('گذرواژه باید حداقل یک حرف داشته باشد.');
  }
  if (typeof password === 'string' && !/[0-9]/.test(password)) {
    problems.push('گذرواژه باید حداقل یک رقم داشته باشد.');
  }
  if (context.nationalId && password === context.nationalId) {
    problems.push('گذرواژه جدید نباید با شناسه ملی یکسان باشد.');
  }

  if (problems.length > 0) {
    throw new AppError('گذرواژه شرایط امنیتی را برآورده نمی‌کند.', {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: ERROR_CODES.PASSWORD_POLICY_VIOLATION,
      details: problems,
    });
  }
  return true;
}

export default { hashPassword, verifyPassword, assertPasswordPolicy, truncateForBcrypt };
