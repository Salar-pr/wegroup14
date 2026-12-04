/**
 * Student routes, mounted at /api/student.
 * The student is always taken from the logged-in user, never from the URL or body.
 */
import { Router } from 'express';
import { authenticate, requirePasswordChanged } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import * as studentController from '../modules/student/student.controller.js';
import {
  announcementIdParamSchema,
  attendanceQuerySchema,
  gradesQuerySchema,
  homeworkIdParamSchema,
  homeworkListQuerySchema,
  submitHomeworkBodySchema,
} from '../modules/student/student.validators.js';

const studentRouter = Router();

studentRouter.use(authenticate, requirePasswordChanged, authorize('STUDENT'));

studentRouter.get('/profile', studentController.getProfile);
studentRouter.get('/schedule', studentController.getSchedule);
studentRouter.get('/grades', validate({ query: gradesQuerySchema }), studentController.getGrades);
studentRouter.get(
  '/attendance',
  validate({ query: attendanceQuerySchema }),
  studentController.getAttendance,
);
studentRouter.get(
  '/homework',
  validate({ query: homeworkListQuerySchema }),
  studentController.getHomeworkListHandler,
);
studentRouter.get(
  '/homework/:id',
  validate({ params: homeworkIdParamSchema }),
  studentController.getHomeworkDetailHandler,
);
studentRouter.post(
  '/homework/:id/submissions',
  validate({ params: homeworkIdParamSchema, body: submitHomeworkBodySchema }),
  studentController.submitHomeworkHandler,
);
studentRouter.get('/announcements', studentController.getAnnouncementsHandler);
studentRouter.get(
  '/announcements/:id',
  validate({ params: announcementIdParamSchema }),
  studentController.getAnnouncementDetailHandler,
);

export default studentRouter;
export { studentRouter };
