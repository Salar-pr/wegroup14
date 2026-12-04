// Main API router: health checks, auth and the four role routers.
import { Router } from 'express';
import { authRouter } from './auth.routes.js';
import { adminRouter } from './admin.routes.js';
import { teacherRouter } from './teacher.routes.js';
import { studentRouter } from './student.routes.js';
import { parentRouter } from './parent.routes.js';
import { prisma } from '../config/database.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { HTTP_STATUS } from '../constants/http.js';
import config from '../config/environment.js';

export function createApiRouter() {
  const apiRouter = Router();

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
    }),
  );

  apiRouter.use('/auth', authRouter);
  apiRouter.use('/admin', adminRouter);
  apiRouter.use('/teacher', teacherRouter);
  apiRouter.use('/student', studentRouter);
  apiRouter.use('/parent', parentRouter);

  return apiRouter;
}

export default createApiRouter;
