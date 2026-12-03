import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { authorize } from '../../src/middlewares/authorize.js';
import { validate } from '../../src/middlewares/validate.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { AppError, forbidden } from '../../src/errors/AppError.js';

/** Minimal express-like doubles. */
const makeRes = () => {
  const res = {
    statusCode: 200,
    body: undefined,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
    setHeader() {},
  };
  return res;
};

describe('authorize middleware', () => {
  it('rejects unauthenticated requests', () => {
    const next = vi.fn();
    authorize('MANAGER')({ auth: undefined }, makeRes(), next);
    expect(next.mock.calls[0][0].statusCode).toBe(401);
  });

  it('allows a matching role', () => {
    const next = vi.fn();
    authorize(['MANAGER', 'TEACHER'])({ auth: { userId: 'u1', role: 'TEACHER' } }, makeRes(), next);
    expect(next).toHaveBeenCalledWith();
  });

  it('blocks a non-matching role with 403', () => {
    const next = vi.fn();
    authorize('MANAGER')({ auth: { userId: 'u1', role: 'STUDENT' } }, makeRes(), next);
    expect(next.mock.calls[0][0].statusCode).toBe(403);
  });

  it('fails fast on unknown roles (typo protection)', () => {
    expect(() => authorize('ADMIN')).toThrowError(TypeError);
  });
});

describe('validate middleware', () => {
  const schema = z.object({ nationalId: z.string().regex(/^[0-9]{10}$/) });

  it('passes parsed data forward', () => {
    const req = { body: { nationalId: '0010000001' } };
    const next = vi.fn();
    validate({ body: schema })(req, makeRes(), next);
    expect(next).toHaveBeenCalledWith();
    expect(req.body.nationalId).toBe('0010000001');
  });

  it('rejects invalid data with 422 + field path', () => {
    const next = vi.fn();
    validate({ body: schema })({ body: { nationalId: '12' } }, makeRes(), next);
    const error = next.mock.calls[0][0];
    expect(error.statusCode).toBe(422);
    expect(error.details[0].path).toBe('body.nationalId');
  });
});

describe('central error handler', () => {
  it('serialises an AppError with the shared envelope', () => {
    const req = { requestId: 'req-1', method: 'GET', originalUrl: '/api/x' };
    const res = makeRes();
    errorHandler(forbidden('nope'), req, res, () => {});
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      error: { code: 'FORBIDDEN', message: 'nope' },
      requestId: 'req-1',
    });
  });

  it('hides unexpected error messages and never leaks the stack in the body (production)', () => {
    const previousEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    const req = { requestId: 'req-2', method: 'POST', originalUrl: '/api/y' };
    const res = makeRes();
    errorHandler(new Error('database exploded: password=hunter2'), req, res, () => {});
    expect(res.statusCode).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
    process.env.NODE_ENV = previousEnv;
  });

  it('keeps validation details for operational errors', () => {
    const req = { requestId: 'req-3', method: 'POST', originalUrl: '/api/z' };
    const res = makeRes();
    errorHandler(
      new AppError('bad', { statusCode: 422, details: [{ path: 'body.x', message: 'required' }] }),
      req,
      res,
      () => {},
    );
    expect(res.body.error.details).toHaveLength(1);
  });
});
