/**
 * Administration API router (`/api/admin`).
 *
 * Auto-mounted by `server/src/routes/index.js` at `/api/admin`.
 * Strictly protected by `authenticate` -> `requirePasswordChanged` -> `managerOnly`.
 */
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../middlewares/authenticate.js';
import { managerOnly } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import * as adminController from '../modules/admin/controllers/admin.controller.js';
import {
  assignClassStudentsBodySchema,
  assignClassTeacherBodySchema,
  assignStudentClassBodySchema,
  assignStudentParentBodySchema,
  assignSubjectBodySchema,
  assignTeacherClassSubjectBodySchema,
  assignTeacherSubjectsBulkBodySchema,
  attendanceStatsQuerySchema,
  changeUserRoleBodySchema,
  createAnnouncementBodySchema,
  createClassBodySchema,
  createGradeBodySchema,
  createHomeworkBodySchema,
  createPaymentBodySchema,
  createStudentBodySchema,
  createSubjectBodySchema,
  createTeacherBodySchema,
  createUserBodySchema,
  financeSummaryQuerySchema,
  gradeSummaryQuerySchema,
  homeworkSubmissionParamsSchema,
  idParamSchema,
  listAnnouncementsQuerySchema,
  listAttendanceQuerySchema,
  listClassesQuerySchema,
  listGradesQuerySchema,
  listHomeworkQuerySchema,
  listPaymentsQuerySchema,
  listStudentsQuerySchema,
  listSubjectsQuerySchema,
  listTeachersQuerySchema,
  listUsersQuerySchema,
  recordAttendanceBodySchema,
  recordPaymentSettleBodySchema,
  resetPasswordBodySchema,
  studentParentParamsSchema,
  teacherAssignmentParamsSchema,
  updateAnnouncementBodySchema,
  updateAttendanceBodySchema,
  updateClassBodySchema,
  updateGradeBodySchema,
  updateHomeworkBodySchema,
  updatePaymentBodySchema,
  updateSchoolSettingsBodySchema,
  updateStudentBodySchema,
  updateSubjectBodySchema,
  updateSubmissionBodySchema,
  updateTeacherBodySchema,
  updateUserBodySchema,
  upsertScheduleSlotBodySchema,
} from '../modules/admin/validators/admin.validators.js';
import {
  getMessageHandler,
  listMessagesHandler,
  sendMessageHandler,
} from '../modules/messages/messages.controller.js';
import {
  listMessagesQuerySchema,
  messageIdParamSchema,
  sendMessageSchema,
} from '../modules/messages/messages.validators.js';

export const adminRouter = Router();

// Enforce authentication, completed initial password change, and sole MANAGER role on every endpoint
adminRouter.use(authenticate, requirePasswordChanged, managerOnly);

/* ───────────────────────── K. Dashboard & L. Settings ───────────────────────── */
adminRouter.get('/dashboard', adminController.getDashboardOverview);
adminRouter.get('/settings', adminController.getSettings);
adminRouter.patch(
  '/settings',
  validate({ body: updateSchoolSettingsBodySchema }),
  adminController.updateSettings,
);
adminRouter.put(
  '/settings',
  validate({ body: updateSchoolSettingsBodySchema }),
  adminController.updateSettings,
);

/* ───────────────────────── A. User Management ───────────────────────── */
adminRouter.get('/users', validate({ query: listUsersQuerySchema }), adminController.listUsers);
adminRouter.post('/users', validate({ body: createUserBodySchema }), adminController.createUser);
adminRouter.get('/users/:id', validate({ params: idParamSchema }), adminController.getUser);
adminRouter.patch(
  '/users/:id',
  validate({ params: idParamSchema, body: updateUserBodySchema }),
  adminController.updateUser,
);
adminRouter.post(
  '/users/:id/deactivate',
  validate({ params: idParamSchema }),
  adminController.deactivateUser,
);
adminRouter.post(
  '/users/:id/activate',
  validate({ params: idParamSchema }),
  adminController.activateUser,
);
adminRouter.post(
  '/users/:id/reset-password',
  validate({ params: idParamSchema, body: resetPasswordBodySchema }),
  adminController.resetUserPassword,
);
adminRouter.patch(
  '/users/:id/role',
  validate({ params: idParamSchema, body: changeUserRoleBodySchema }),
  adminController.changeUserRole,
);

/* ───────────────────────── B. Student Management ───────────────────────── */
adminRouter.get(
  '/students',
  validate({ query: listStudentsQuerySchema }),
  adminController.listStudents,
);
adminRouter.post(
  '/students',
  validate({ body: createStudentBodySchema }),
  adminController.createStudent,
);
adminRouter.get(
  '/students/:id',
  validate({ params: idParamSchema }),
  adminController.getStudent,
);
adminRouter.patch(
  '/students/:id',
  validate({ params: idParamSchema, body: updateStudentBodySchema }),
  adminController.updateStudent,
);
adminRouter.post(
  '/students/:id/deactivate',
  validate({ params: idParamSchema }),
  adminController.deactivateStudent,
);
adminRouter.patch(
  '/students/:id/classroom',
  validate({ params: idParamSchema, body: assignStudentClassBodySchema }),
  adminController.assignStudentClassroom,
);
adminRouter.post(
  '/students/:id/parents',
  validate({ params: idParamSchema, body: assignStudentParentBodySchema }),
  adminController.assignStudentParent,
);
adminRouter.delete(
  '/students/:id/parents/:parentProfileId',
  validate({ params: studentParentParamsSchema }),
  adminController.removeStudentParent,
);
adminRouter.get(
  '/students/:id/academic-history',
  validate({ params: idParamSchema }),
  adminController.getStudentAcademicHistory,
);

/* ───────────────────────── C. Teacher Management ───────────────────────── */
adminRouter.get(
  '/teachers',
  validate({ query: listTeachersQuerySchema }),
  adminController.listTeachers,
);
adminRouter.post(
  '/teachers',
  validate({ body: createTeacherBodySchema }),
  adminController.createTeacher,
);
adminRouter.get(
  '/teachers/:id',
  validate({ params: idParamSchema }),
  adminController.getTeacher,
);
adminRouter.patch(
  '/teachers/:id',
  validate({ params: idParamSchema, body: updateTeacherBodySchema }),
  adminController.updateTeacher,
);
adminRouter.post(
  '/teachers/:id/deactivate',
  validate({ params: idParamSchema }),
  adminController.deactivateTeacher,
);
adminRouter.post(
  '/teachers/:id/classes',
  validate({ params: idParamSchema, body: assignTeacherClassSubjectBodySchema }),
  adminController.assignTeacherClass,
);
adminRouter.post(
  '/teachers/:id/subjects',
  validate({ params: idParamSchema, body: assignTeacherSubjectsBulkBodySchema }),
  adminController.assignTeacherSubjectsBulk,
);
adminRouter.delete(
  '/teachers/:id/assignments/:assignmentId',
  validate({ params: teacherAssignmentParamsSchema }),
  adminController.removeTeacherAssignment,
);
adminRouter.get(
  '/teachers/:id/schedule',
  validate({ params: idParamSchema }),
  adminController.getTeacherSchedule,
);

/* ───────────────────────── D. Class & Schedule Management ───────────────────────── */
adminRouter.get(
  '/classes',
  validate({ query: listClassesQuerySchema }),
  adminController.listClasses,
);
adminRouter.post(
  '/classes',
  validate({ body: createClassBodySchema }),
  adminController.createClass,
);
adminRouter.get('/classes/:id', validate({ params: idParamSchema }), adminController.getClass);
adminRouter.patch(
  '/classes/:id',
  validate({ params: idParamSchema, body: updateClassBodySchema }),
  adminController.updateClass,
);
adminRouter.post(
  '/classes/:id/students',
  validate({ params: idParamSchema, body: assignClassStudentsBodySchema }),
  adminController.assignClassStudents,
);
adminRouter.post(
  '/classes/:id/teachers',
  validate({ params: idParamSchema, body: assignClassTeacherBodySchema }),
  adminController.assignClassTeacher,
);
adminRouter.post(
  '/classes/:id/schedule',
  validate({ params: idParamSchema, body: upsertScheduleSlotBodySchema }),
  adminController.upsertClassScheduleSlot,
);
adminRouter.delete(
  '/schedules/:id',
  validate({ params: idParamSchema }),
  adminController.deleteScheduleSlot,
);

/* ───────────────────────── E. Subject Management ───────────────────────── */
adminRouter.get(
  '/subjects',
  validate({ query: listSubjectsQuerySchema }),
  adminController.listSubjects,
);
adminRouter.post(
  '/subjects',
  validate({ body: createSubjectBodySchema }),
  adminController.createSubject,
);
adminRouter.get(
  '/subjects/:id',
  validate({ params: idParamSchema }),
  adminController.getSubject,
);
adminRouter.patch(
  '/subjects/:id',
  validate({ params: idParamSchema, body: updateSubjectBodySchema }),
  adminController.updateSubject,
);
adminRouter.post(
  '/subjects/:id/assignments',
  validate({ params: idParamSchema, body: assignSubjectBodySchema }),
  adminController.assignSubject,
);

/* ───────────────────────── F. Attendance Management ───────────────────────── */
adminRouter.get(
  '/attendance/stats',
  validate({ query: attendanceStatsQuerySchema }),
  adminController.getAttendanceStatistics,
);
adminRouter.get(
  '/attendance',
  validate({ query: listAttendanceQuerySchema }),
  adminController.listAttendance,
);
adminRouter.post(
  '/attendance',
  validate({ body: recordAttendanceBodySchema }),
  adminController.recordAttendance,
);
adminRouter.patch(
  '/attendance/:id',
  validate({ params: idParamSchema, body: updateAttendanceBodySchema }),
  adminController.updateAttendance,
);

/* ───────────────────────── G. Grades Management ───────────────────────── */
adminRouter.get(
  '/grades/summary',
  validate({ query: gradeSummaryQuerySchema }),
  adminController.getGradesSummary,
);
adminRouter.get('/grades', validate({ query: listGradesQuerySchema }), adminController.listGrades);
adminRouter.post(
  '/grades',
  validate({ body: createGradeBodySchema }),
  adminController.createGrade,
);
adminRouter.patch(
  '/grades/:id',
  validate({ params: idParamSchema, body: updateGradeBodySchema }),
  adminController.updateGrade,
);
adminRouter.delete(
  '/grades/:id',
  validate({ params: idParamSchema }),
  adminController.deleteGrade,
);

/* ───────────────────────── H. Homework Management ───────────────────────── */
adminRouter.get(
  '/homework',
  validate({ query: listHomeworkQuerySchema }),
  adminController.listHomework,
);
adminRouter.post(
  '/homework',
  validate({ body: createHomeworkBodySchema }),
  adminController.createHomework,
);
adminRouter.get(
  '/homework/:id',
  validate({ params: idParamSchema }),
  adminController.getHomework,
);
adminRouter.patch(
  '/homework/:id',
  validate({ params: idParamSchema, body: updateHomeworkBodySchema }),
  adminController.updateHomework,
);
adminRouter.delete(
  '/homework/:id',
  validate({
    params: idParamSchema,
    query: z.object({ force: z.enum(['true', 'false']).optional() }),
  }),
  adminController.deleteHomework,
);
adminRouter.get(
  '/homework/:id/submissions',
  validate({ params: idParamSchema }),
  adminController.listHomeworkSubmissions,
);
adminRouter.patch(
  '/homework/:id/submissions/:submissionId',
  validate({ params: homeworkSubmissionParamsSchema, body: updateSubmissionBodySchema }),
  adminController.updateHomeworkSubmission,
);

/* ───────────────────────── I. Announcements ───────────────────────── */
adminRouter.get(
  '/announcements',
  validate({ query: listAnnouncementsQuerySchema }),
  adminController.listAnnouncements,
);
adminRouter.post(
  '/announcements',
  validate({ body: createAnnouncementBodySchema }),
  adminController.createAnnouncement,
);
adminRouter.get(
  '/announcements/:id',
  validate({ params: idParamSchema }),
  adminController.getAnnouncement,
);
adminRouter.patch(
  '/announcements/:id',
  validate({ params: idParamSchema, body: updateAnnouncementBodySchema }),
  adminController.updateAnnouncement,
);
adminRouter.post(
  '/announcements/:id/publish',
  validate({ params: idParamSchema }),
  adminController.publishAnnouncement,
);
adminRouter.post(
  '/announcements/:id/archive',
  validate({ params: idParamSchema }),
  adminController.archiveAnnouncement,
);
adminRouter.delete(
  '/announcements/:id',
  validate({ params: idParamSchema }),
  adminController.deleteAnnouncement,
);

/* ───────────────────────── J. Finance & Tuition Payments ───────────────────────── */
adminRouter.get(
  '/finance/summary',
  validate({ query: financeSummaryQuerySchema }),
  adminController.getFinanceSummary,
);
adminRouter.get(
  '/payments',
  validate({ query: listPaymentsQuerySchema }),
  adminController.listPayments,
);
adminRouter.post(
  '/payments',
  validate({ body: createPaymentBodySchema }),
  adminController.createPayment,
);
adminRouter.get(
  '/payments/:id',
  validate({ params: idParamSchema }),
  adminController.getPayment,
);
adminRouter.post(
  '/payments/:id/pay',
  validate({ params: idParamSchema, body: recordPaymentSettleBodySchema }),
  adminController.settlePayment,
);
adminRouter.patch(
  '/payments/:id',
  validate({ params: idParamSchema, body: updatePaymentBodySchema }),
  adminController.updatePayment,
);

/* ───────────────────────── Parent <-> Administration Messaging ───────────────────────── */
adminRouter.get('/messages', validate({ query: listMessagesQuerySchema }), listMessagesHandler);
adminRouter.post('/messages', validate({ body: sendMessageSchema }), sendMessageHandler);
adminRouter.get('/messages/:id', validate({ params: messageIdParamSchema }), getMessageHandler);

export default adminRouter;
