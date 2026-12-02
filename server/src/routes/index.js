/**
 * Main API router — OWNED BY TASK 01. Other developers must not edit this file.
 *
 * ─────────────── Router integration contract (Task 02 / Task 03) ───────────────
 * Create exactly these files:
 *
 *   server/src/routes/admin.routes.js     →  mounts at  /api/admin
 *   server/src/routes/teacher.routes.js   →  mounts at  /api/teacher
 *   server/src/routes/student.routes.js   →  mounts at  /api/student
 *   server/src/routes/parent.routes.js    →  mounts at  /api/parent
 *
 * Each file MUST export an Express Router, either as the default export or as a
 * named export matching the file name:
 *
 *   import { Router } from 'express';
 *   import { authenticate, requirePasswordChanged } from '../middlewares/authenticate.js';
 *   import { authorize } from '../middlewares/authorize.js';
 *
 *   const adminRouter = Router();
 *   adminRouter.use(authenticate, requirePasswordChanged, authorize('MANAGER'));
 *   adminRouter.get('/students', …);
 *
 *   export default adminRouter;      // ✅ default export preferred
 *   export { adminRouter };          // ✅ named export also accepted
 *
 * Rules for those routers
 *  • Never re-mount `/api/auth` — it is owned here.
 *  • Always authenticate + authorize inside your router.
 *  • Import the shared Prisma client from `../config/database.js`.
 *  • Respond with `sendSuccess` / `sendCreated` from `../utils/response.js`.
 *  • Throw `AppError` helpers from `../errors/AppError.js` — never `res.status` by hand for errors.
 *  • Protect records with the helpers in `../policies/index.js` (IDOR defence).
 *
 * A router file that does not exist yet is simply skipped, so the API boots
 * before the other tasks are merged; it is picked up automatically once added.
 * ──────────────────────────────────────────────────────────────────────────────
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { authRouter } from './auth.routes.js';
import { prisma } from '../config/database.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { HTTP_STATUS } from '../constants/http.js';
import config from '../config/environment.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

/** Feature routers owned by the other tasks, with the path they mount on. */
const FEATURE_ROUTERS = [
  { file: 'admin.routes.js', mount: '/admin', exportNames: ['adminRouter', 'default'] },
  { file: 'teacher.routes.js', mount: '/teacher', exportNames: ['teacherRouter', 'default'] },
  { file: 'student.routes.js', mount: '/student', exportNames: ['studentRouter', 'default'] },
  { file: 'parent.routes.js', mount: '/parent', exportNames: ['parentRouter', 'default'] },
];

/**
 * Loads a feature router when the file exists.
 * Supports `export default router` and `export { <name>Router }`.
 */
async function loadFeatureRouter({ file, exportNames }) {
  const filePath = path.join(currentDir, file);
  if (!fs.existsSync(filePath)) return null;

  const module = await import(new URL(`./${file}`, import.meta.url).href);
  for (const exportName of exportNames) {
    const candidate = exportName === 'default' ? module.default : module[exportName];
    if (typeof candidate === 'function') {
      // Express Routers are functions with a `use` method — a light sanity check.
      if (typeof candidate.use !== 'function') {
        throw new TypeError(`[routes/index.js] ${file}: "${exportName}" is not an Express Router.`);
      }
      return candidate;
    }
  }
  throw new TypeError(
    `[routes/index.js] ${file} must export a Router (default or one of: ${exportNames.join(', ')}).`,
  );
}

/**
 * Builds the complete API router.
 * Async because feature routers are mounted dynamically.
 */
export async function createApiRouter() {
  const apiRouter = Router();

  /* ── Health / readiness (no auth, no rate limit) ── */
  apiRouter.get('/health', (_req, res) =>
    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: {
        status: 'ok',
        uptimeSeconds: Math.round(process.uptime()),
        environment: config.env,
        timestamp: new Date().toISOString(),
      },
    }),
  );

  apiRouter.get(
    '/health/ready',
    asyncHandler(async (_req, res) => {
      await prisma.$queryRaw`SELECT 1`;
      return res.status(HTTP_STATUS.OK).json({
        success: true,
        data: { status: 'ready', database: 'connected' },
      });
    }),
  );

  apiRouter.get('/', (_req, res) =>
    sendSuccess(res, {
      name: 'مدرسه‌یار API',
      version: '1.0.0',
      endpoints: {
        auth: `${config.apiPrefix}/auth`,
        admin: `${config.apiPrefix}/admin`,
        teacher: `${config.apiPrefix}/teacher`,
        student: `${config.apiPrefix}/student`,
        parent: `${config.apiPrefix}/parent`,
        health: `${config.apiPrefix}/health`,
      },
      docs: 'server/README.md · server/INTEGRATION_CONTRACT.md',
    }),
  );

  /* ── Auth (owned by TASK 01) ── */
  apiRouter.use('/auth', authRouter);

  /* ── Feature routers from the other tasks (auto-mounted when present) ── */
  for (const definition of FEATURE_ROUTERS) {
    const router = await loadFeatureRouter(definition);
    if (router) {
      apiRouter.use(definition.mount, router);
    } else if (!config.isTest) {
      // Useful signal during development, harmless in production logs.
      console.log(
        `[routes] ${definition.file} not found — ${config.apiPrefix}${definition.mount} is not mounted yet.`,
      );
    }
  }

  return apiRouter;
}

export default createApiRouter;
