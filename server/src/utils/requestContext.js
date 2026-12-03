/** Helpers to extract safe, minimal request metadata for auditing. */
import crypto from 'node:crypto';

/** Normalises proxy headers so logs/audits store a usable client IP. */
export function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : (forwarded ?? '').split(',')[0];
  const ip = (raw || req.ip || req.socket?.remoteAddress || '').trim();
  return ip.replace(/^::ffff:/, '').slice(0, 45) || undefined;
}

export function getUserAgent(req) {
  const value = req.headers['user-agent'];
  return typeof value === 'string' ? value.slice(0, 300) : undefined;
}

export function ensureRequestId(req, res) {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && incoming.length > 0 && incoming.length <= 100
      ? incoming
      : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  return requestId;
}
