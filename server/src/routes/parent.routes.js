/**
 * Parent routes, mounted at /api/parent.
 * Every /children/:studentId route checks the parent-student link in the
 * service layer. Messages to the school office live under /api/parent/messages.
 */
import { Router } from 'express';
import { authenticate, requirePasswordChanged } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import * as parentController from '../modules/parent/parent.controller.js';
import {
  attendanceQuerySchema,
  gradesQuerySchema,
  homeworkListQuerySchema,
  studentIdParamSchema,
} from '../modules/parent/parent.validators.js';
import * as messagesController from '../modules/messages/messages.controller.js';
import {
  listMessagesQuerySchema,
  messageIdParamSchema,
  sendMessageSchema,
} from '../modules/messages/messages.validators.js';

const parentRouter = Router();

parentRouter.use(authenticate, requirePasswordChanged, authorize('PARENT'));

parentRouter.get('/profile', parentController.getProfile);
parentRouter.get('/children', parentController.getChildren);
parentRouter.get(
  '/children/:studentId',
  validate({ params: studentIdParamSchema }),
  parentController.getChildDetail,
);
parentRouter.get(
  '/children/:studentId/grades',
  validate({ params: studentIdParamSchema, query: gradesQuerySchema }),
  parentController.getChildGrades,
);
parentRouter.get(
  '/children/:studentId/attendance',
  validate({ params: studentIdParamSchema, query: attendanceQuerySchema }),
  parentController.getChildAttendance,
);
parentRouter.get(
  '/children/:studentId/homework',
  validate({ params: studentIdParamSchema, query: homeworkListQuerySchema }),
  parentController.getChildHomework,
);
parentRouter.get(
  '/children/:studentId/schedule',
  validate({ params: studentIdParamSchema }),
  parentController.getChildSchedule,
);
parentRouter.get(
  '/children/:studentId/finance',
  validate({ params: studentIdParamSchema }),
  parentController.getChildFinance,
);
parentRouter.get('/announcements', parentController.getAnnouncements);

// Messaging (parent ↔ school administration)
parentRouter.post(
  '/messages',
  validate({ body: sendMessageSchema }),
  messagesController.sendMessageHandler,
);
parentRouter.get(
  '/messages',
  validate({ query: listMessagesQuerySchema }),
  messagesController.listMessagesHandler,
);
parentRouter.get(
  '/messages/:id',
  validate({ params: messageIdParamSchema }),
  messagesController.getMessageHandler,
);

export default parentRouter;
export { parentRouter };
