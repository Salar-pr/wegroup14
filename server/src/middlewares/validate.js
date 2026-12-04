/**
 * `validate` - request validation with Zod.
 *
 * Every router uses the same middleware so error shapes stay identical:
 *   { success:false, error:{ code:'VALIDATION_ERROR', message, details:[{path,message}] }, requestId }
 *
 * Usage:
 *   router.post('/', validate({ body: loginSchema }), handler)
 *   router.get('/', validate({ query: listSchema }), handler)
 *
 * The parsed (and coerced) values replace `req.body` / `req.query` / `req.params`.
 */
import { AppError } from '../errors/AppError.js';
import { ERROR_CODES, HTTP_STATUS } from '../constants/http.js';

export function validate(schemas = {}) {
  return function validateMiddleware(req, _res, next) {
    const details = [];
    const parsedValues = {};

    for (const [source, schema] of Object.entries(schemas)) {
      if (!schema) continue;
      const result = schema.safeParse(req[source]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          details.push({
            path: [source, ...issue.path].join('.'),
            message: issue.message,
          });
        }
      } else {
        parsedValues[source] = result.data;
      }
    }

    if (details.length > 0) {
      return next(
        new AppError('داده‌های ارسالی معتبر نیست.', {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: ERROR_CODES.VALIDATION_ERROR,
          details,
        }),
      );
    }

    for (const [source, value] of Object.entries(parsedValues)) {
      if (source === 'query') {
        // Express 5 makes req.query a getter; assigning via defineProperty keeps
        // compatibility with both Express 4 and 5.
        Object.defineProperty(req, 'query', { value, writable: true, configurable: true });
      } else {
        req[source] = value;
      }
    }

    return next();
  };
}

export default validate;
