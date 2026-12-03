/**
 * Express application factory (`createApp`).
 *
 * Kept separate from `server.js` so tests can import the app without binding a
 * port. Order of middleware matters and is documented inline.
 */
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import config from './config/environment.js';
import { createApiRouter } from './routes/index.js';
import { globalApiLimiter } from './middlewares/rateLimit.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { requestContext, requestLogger } from './middlewares/requestLogger.js';
import { sendSuccess } from './utils/response.js';

/**
 * @returns {Promise<import('express').Express>}
 */
export async function createApp() {
  const app = express();

  // Behind the Vite dev proxy / any reverse proxy we must trust exactly one hop
  // so rate limiting and secure cookies see the real client.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  /* 1. Security headers */
  app.use(
    helmet({
      contentSecurityPolicy: config.isProduction ? undefined : false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  /* 2. CORS — explicit origins only, credentials allowed for the refresh cookie */
  app.use(
    cors({
      origin: (origin, callback) => {
        // Same-origin / curl requests have no Origin header.
        if (!origin) return callback(null, true);
        if (config.corsOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
    }),
  );

  /* 3. Body + cookie parsing (1 MB cap; the API is JSON only) */
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  /* 4. Request id + structured logging */
  app.use(requestContext);
  app.use(requestLogger);

  /* 5. Root ping (outside the API prefix) */
  app.get('/', (_req, res) =>
    sendSuccess(res, { service: 'school-management-api', docs: '/api' }),
  );

  /* 6. API */
  app.use(config.apiPrefix, globalApiLimiter);
  app.use(config.apiPrefix, await createApiRouter());

  /* 7. 404 + centralized errors (must stay last) */
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp;
