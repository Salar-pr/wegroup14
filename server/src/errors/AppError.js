/**
 * Operational error type used across the API.
 *
 * Anything thrown that is *not* an AppError is treated as an unexpected bug by
 * the central error handler: it is logged with a stack trace and reported to the
 * client as a generic 500 (never leaking internals in production).
 */
import { ERROR_CODES, HTTP_STATUS } from '../constants/http.js';

export class AppError extends Error {
  /**
   * @param {string} message safe, human readable (Persian is fine) message
   * @param {object} [options]
   * @param {number} [options.statusCode]
   * @param {string} [options.code]
   * @param {unknown} [options.details] validation details, field errors, ...
   * @param {boolean} [options.isOperational]
   * @param {Error} [options.cause]
   */
  constructor(message, options = {}) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.statusCode = options.statusCode ?? HTTP_STATUS.BAD_REQUEST;
    this.code = options.code ?? ERROR_CODES.VALIDATION_ERROR;
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;
    Error.captureStackTrace?.(this, AppError);
  }
}

export const badRequest = (message, details) =>
  new AppError(message, {
    statusCode: HTTP_STATUS.BAD_REQUEST,
    code: ERROR_CODES.VALIDATION_ERROR,
    details,
  });

export const unauthorized = (message = 'احراز هویت لازم است.', code = ERROR_CODES.UNAUTHORIZED) =>
  new AppError(message, { statusCode: HTTP_STATUS.UNAUTHORIZED, code });

export const invalidCredentials = () =>
  new AppError('شناسه ملی یا گذرواژه نادرست است.', {
    statusCode: HTTP_STATUS.UNAUTHORIZED,
    code: ERROR_CODES.INVALID_CREDENTIALS,
  });

export const passwordChangeRequired = () =>
  new AppError('برای ادامه، ابتدا باید گذرواژه خود را تغییر دهید.', {
    statusCode: HTTP_STATUS.FORBIDDEN,
    code: ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
  });

export const forbidden = (message = 'دسترسی به این منبع مجاز نیست.') =>
  new AppError(message, { statusCode: HTTP_STATUS.FORBIDDEN, code: ERROR_CODES.FORBIDDEN });

export const notFound = (message = 'منبع مورد نظر یافت نشد.') =>
  new AppError(message, {
    statusCode: HTTP_STATUS.NOT_FOUND,
    code: ERROR_CODES.RESOURCE_NOT_FOUND,
  });

export const conflict = (message, details) =>
  new AppError(message, {
    statusCode: HTTP_STATUS.CONFLICT,
    code: ERROR_CODES.RESOURCE_CONFLICT,
    details,
  });

export const unprocessable = (message, details) =>
  new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code: ERROR_CODES.VALIDATION_ERROR,
    details,
  });

export const internal = (message = 'خطای داخلی سرور.', cause) =>
  new AppError(message, {
    statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
    code: ERROR_CODES.INTERNAL_ERROR,
    isOperational: false,
    cause,
  });

export default AppError;
