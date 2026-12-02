/**
 * Single response envelope for the whole API.
 *
 * Success:  { success: true,  data, meta? }
 * Failure:  { success: false, error: { code, message, details? }, requestId }
 *
 * Task 02 / 03 developers MUST use these helpers so the frontend sees one shape.
 */

/** @param {import('express').Response} res */
export function sendSuccess(res, data = null, meta, statusCode = 200) {
  const body = { success: true, data };
  if (meta !== undefined) body.meta = meta;
  return res.status(statusCode).json(body);
}

export function sendCreated(res, data = null, meta) {
  return sendSuccess(res, data, meta, 201);
}

export function sendNoContent(res) {
  return res.status(204).end();
}

/** Pagination metadata helper: `buildPaginated(items, total, page, pageSize)`. */
export function buildPaginated(items, total, page, pageSize) {
  const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
  return {
    data: items,
    meta: {
      pagination: {
        total,
        page,
        pageSize,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    },
  };
}
