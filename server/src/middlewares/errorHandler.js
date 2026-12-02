/**
 * Centralized error handling: the ONLY place that turns errors into responses.
 *
 * Guarantees
 *  • Known (operational) errors keep their status, code and safe message.
 *  • Unknown errors become a generic 500 in production (no stacks, no internals).
 *  • Passwords, tokens and hashes never appear in logs (logger redacts them).
 *  • Prisma errors are mapped to meaningful HTTP responses.
 */
import { Prisma } from '@prisma/client';
import config from '../config/environment.js';
import logger from '../utils/logger.js';
import { AppError } from '../errors/AppError.js';
import { ERROR_CODES, HTTP_STATUS } from '../constants/http.js';

function mapPrismaError(error) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case 'P2002': {
        const target = Array.isArray(error.meta?.target) ? error.meta.target.join(', ') : 'کلید یکتا';
        return new AppError('داده تکراری است.', {
          statusCode: HTTP_STATUS.CONFLICT,
          code: ERROR_CODES.RESOURCE_CONFLICT,
          details: [{ path: target, message: 'این مقدار قبلاً ثبت شده است.' }],
        });
      }
      case 'P2003':
        return new AppError('ارجاع به رکورد وابسته نامعتبر است.', {
          statusCode: HTTP_STATUS.BAD_REQUEST,
          code: ERROR_CODES.VALIDATION_ERROR,
        });
      case 'P2025':
        return new AppError('رکورد مورد نظر یافت نشد.', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
        });
      case 'P2000':
        return new AppError('مقدار ارسالی برای یکی از فیلدها بسیار طولانی است.', {
          statusCode: HTTP_STATUS.BAD_REQUEST,
          code: ERROR_CODES.VALIDATION_ERROR,
        });
      default:
        return null;
    }
  }
  if (error instanceof Prisma.PrismaClientValidationError) {
    return new AppError('درخواست با ساختار داده سازگار نیست.', {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      code: ERROR_CODES.VALIDATION_ERROR,
    });
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return new AppError('اتصال به پایگاه داده برقرار نیست.', {
      statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE,
      code: ERROR_CODES.SERVICE_UNAVAILABLE,
      isOperational: false,
    });
  }
  return null;
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, _next) {
  const prismaMapped = mapPrismaError(error);
  const normalized =
    prismaMapped ??
    (error instanceof AppError
      ? error
      : new AppError('خطای داخلی سرور.', {
          statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
          code: ERROR_CODES.INTERNAL_ERROR,
          isOperational: false,
          cause: error,
        }));

  const statusCode = normalized.statusCode ?? HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const isServerError = statusCode >= 500;

  if (isServerError) {
    logger.error('Unhandled request error', {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      code: normalized.code,
      message: normalized.message,
      // Stack is logged (never returned) so secrets stay server-side.
      stack: error?.stack?.split('\n').slice(0, 8).join(' | '),
    });
  } else {
    logger.warn('Request rejected', {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode,
      code: normalized.code,
    });
  }

  const body = {
    success: false,
    error: {
      // In production, unexpected errors never leak their internal message.
      code: normalized.code ?? ERROR_CODES.INTERNAL_ERROR,
      message:
        isServerError && config.isProduction
          ? 'خطای داخلی سرور رخ داده است.'
          : normalized.message,
      ...(normalized.details !== undefined ? { details: normalized.details } : {}),
    },
    requestId: req.requestId,
  };

  if (config.isDevelopment && isServerError && error?.stack) {
    body.error.stack = error.stack.split('\n').slice(0, 5);
  }

  return res.status(statusCode).json(body);
}

/** 404 fallback for unmatched routes. */
export function notFoundHandler(req, _res, next) {
  next(
    new AppError(`مسیر ${req.method} ${req.originalUrl} وجود ندارد.`, {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: ERROR_CODES.NOT_FOUND,
    }),
  );
}

export default errorHandler;
