/**
 * Teacher API router (`/api/teacher`).
 *
 * Auto-mounted by `server/src/routes/index.js` at `/api/teacher`.
 * Protected by `authenticate` -> `requirePasswordChanged` -> `authorize(ROLES.TEACHER)`
 * plus strict resource-level assignment/ownership checks in `teacher.policies.js`.
 */
import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import { authenticate, requirePasswordChanged } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import * as teacherController from '../modules/teacher/controllers/teacher.controller.js';
import {
  createTeacherAnnouncementBodySchema,
  createTeacherGradeBodySchema,
  createTeacherHomeworkBodySchema,
  gradeTeacherSubmissionBodySchema,
  homeworkSubmissionParamsSchema,
  idParamSchema,
  listTeacherAttendanceQuerySchema,
  listTeacherGradesQuerySchema,
  listTeacherHomeworkQuerySchema,
  listTeacherStudentsQuerySchema,
  recordTeacherAttendanceBodySchema,
  updateTeacherAttendanceBodySchema,
  updateTeacherGradeBodySchema,
  updateTeacherHomeworkBodySchema,
} from '../modules/teacher/validators/teacher.validators.js';

export const teacherRouter = Router();

teacherRouter.use(authenticate, requirePasswordChanged, authorize(ROLES.TEACHER));

/* ───────────────────────── Own Profile, Classes, Students, Subjects, Schedule ───────────────────────── */
teacherRouter.get('/profile', teacherController.getProfile);
teacherRouter.get('/classes', teacherController.listClasses);
teacherRouter.get(
  '/classes/:id',
  validate({ params: idParamSchema }),
  teacherController.getClassDetail,
);
teacherRouter.get(
  '/students',
  validate({ query: listTeacherStudentsQuerySchema }),
  teacherController.listStudents,
);
teacherRouter.get(
  '/students/:id',
  validate({ params: idParamSchema }),
  teacherController.getStudentDetail,
);
teacherRouter.get('/subjects', teacherController.listSubjects);
teacherRouter.get('/schedule', teacherController.getSchedule);

/* ───────────────────────── Attendance ───────────────────────── */
teacherRouter.get(
  '/attendance',
  validate({ query: listTeacherAttendanceQuerySchema }),
  teacherController.listAttendance,
);
teacherRouter.post(
  '/attendance',
  validate({ body: recordTeacherAttendanceBodySchema }),
  teacherController.recordAttendance,
);
teacherRouter.patch(
  '/attendance/:id',
  validate({ params: idParamSchema, body: updateTeacherAttendanceBodySchema }),
  teacherController.updateAttendance,
);

/* ───────────────────────── Grades ───────────────────────── */
teacherRouter.get(
  '/grades',
  validate({ query: listTeacherGradesQuerySchema }),
  teacherController.listGrades,
);
teacherRouter.post(
  '/grades',
  validate({ body: createTeacherGradeBodySchema }),
  teacherController.createGrade,
);
teacherRouter.patch(
  '/grades/:id',
  validate({ params: idParamSchema, body: updateTeacherGradeBodySchema }),
  teacherController.updateGrade,
);

/* ───────────────────────── Homework & Submissions ───────────────────────── */
teacherRouter.get(
  '/homework',
  validate({ query: listTeacherHomeworkQuerySchema }),
  teacherController.listHomework,
);
teacherRouter.post(
  '/homework',
  validate({ body: createTeacherHomeworkBodySchema }),
  teacherController.createHomework,
);
teacherRouter.get(
  '/homework/:id',
  validate({ params: idParamSchema }),
  teacherController.getHomeworkDetail,
);
teacherRouter.patch(
  '/homework/:id',
  validate({ params: idParamSchema, body: updateTeacherHomeworkBodySchema }),
  teacherController.updateHomework,
);
teacherRouter.get(
  '/homework/:id/submissions',
  validate({ params: idParamSchema }),
  teacherController.listHomeworkSubmissions,
);
teacherRouter.patch(
  '/homework/:id/submissions/:submissionId',
  validate({
    params: homeworkSubmissionParamsSchema,
    body: gradeTeacherSubmissionBodySchema,
  }),
  teacherController.gradeHomeworkSubmission,
);

/* ───────────────────────── Class Announcements ───────────────────────── */
teacherRouter.get('/announcements', teacherController.listAnnouncements);
teacherRouter.get(
  '/announcements/:id',
  validate({ params: idParamSchema }),
  teacherController.getAnnouncementDetail,
);
teacherRouter.post(
  '/announcements',
  validate({ body: createTeacherAnnouncementBodySchema }),
  teacherController.createAnnouncement,
);

export default teacherRouter;
