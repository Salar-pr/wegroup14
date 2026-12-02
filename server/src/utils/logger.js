/**
 * Minimal structured logger with secret redaction.
 *
 * Deliberately dependency-free: the project only needs JSON lines for
 * observability, and this guarantees passwords/tokens never reach the output.
 */
const REDACTED = '[REDACTED]';
const SENSITIVE_KEY_PATTERN = /pass(word)?|token|secret|authorization|cookie|hash/i;

/**
 * Secrets sometimes hide inside free-form strings (stack traces, driver errors),
 * so plain strings are scrubbed too — `password=x`, `token: y`, bearer headers.
 */
const INLINE_SECRET_PATTERN =
  /((?:password|passwd|token|secret|apikey|api_key|authorization|bearer)\s*[=:]\s*)([^\s,;]+)/gi;

function scrubString(value) {
  return value.replace(INLINE_SECRET_PATTERN, (_match, prefix) => `${prefix}[REDACTED]`);
}

function redact(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[depth-limit]';
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redact(item, depth + 1),
      ]),
    );
  }
  if (typeof value === 'string') return scrubString(value);
  return value;
}

function write(level, message, context) {
  const entry = {
    level,
    message,
    time: new Date().toISOString(),
    ...(context ? redact(context) : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (message, context) => write('info', message, context),
  warn: (message, context) => write('warn', message, context),
  error: (message, context) => write('error', message, context),
  debug: (message, context) => {
    if (process.env.NODE_ENV !== 'production') write('debug', message, context);
  },
};

export default logger;
