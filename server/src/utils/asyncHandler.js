/**
 * Wraps an async route handler so rejected promises reach the error handler.
 * Usage: `router.get('/', asyncHandler(async (req, res) => { ... }));`
 */
export function asyncHandler(handler) {
  if (typeof handler !== 'function') {
    throw new TypeError('asyncHandler expects a function');
  }
  return function wrapped(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export default asyncHandler;
