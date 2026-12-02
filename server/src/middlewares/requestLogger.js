/** Adds a request id to every response and logs the request outcome. */
import { ensureRequestId, getClientIp } from '../utils/requestContext.js';
import logger from '../utils/logger.js';
import config from '../config/environment.js';

export function requestContext(req, res, next) {
  ensureRequestId(req, res);
  req.clientIp = getClientIp(req);
  next();
}

export function requestLogger(req, res, next) {
  if (config.isTest) return next();
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    logger.info('http', {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs),
      userId: req.auth?.userId,
    });
  });
  next();
}

export default requestLogger;
