/**
 * Admin module — HTTP controllers.
 *
 * Thin transport handlers delegating all business logic to Admin services
 * and formatting responses with the shared envelope (`sendSuccess`, `sendCreated`, `sendNoContent`).
 */
import { asyncHandler } from '../../../utils/asyncHandler.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../../utils/response.js';
import * as academicsService from '../services/academics.service.js';
import * as classesService from '../services/classes.service.js';
import * as schoolService from '../services/school.service.js';
import * as studentsService from '../services/students.service.js';
import * as teachersService from '../services/teachers.service.js';
import * as usersService from '../services/users.service.js';

function buildRequestContext(req) {
  return {
    actorId: req.auth?.userId ?? null,
    ipAddress: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
  };
}

/* ───────────────────────── A. User Management ───────────────────────── */

export const listUsers = asyncHandler(async (req, res) => {
  const { data, meta } = await usersService.listUsers(req.query);
  return sendSuccess(res, data, meta);
});

export const getUser = asyncHandler(async (req, res) => {
  const result = await usersService.getUserById(req.params.id);
  return sendSuccess(res, result);
});

export const createUser = asyncHandler(async (req, res) => {
  const result = await usersService.createUser(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateUser = asyncHandler(async (req, res) => {
  const result = await usersService.updateUser(req.params.id, req.body, buildRequestContext(req));
  return sendSuccess(res, result);
});

export const deactivateUser = asyncHandler(async (req, res) => {
  const result = await usersService.setUserActivation(
    req.params.id,
    false,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const activateUser = asyncHandler(async (req, res) => {
  const result = await usersService.setUserActivation(
    req.params.id,
    true,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const resetUserPassword = asyncHandler(async (req, res) => {
  const result = await usersService.resetUserPassword(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const changeUserRole = asyncHandler(async (req, res) => {
  const result = await usersService.changeUserRole(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

/* ───────────────────────── B. Student Management ───────────────────────── */

export const listStudents = asyncHandler(async (req, res) => {
  const { data, meta } = await studentsService.listStudents(req.query);
  return sendSuccess(res, data, meta);
});

export const getStudent = asyncHandler(async (req, res) => {
  const result = await studentsService.getStudentById(req.params.id);
  return sendSuccess(res, result);
});

export const createStudent = asyncHandler(async (req, res) => {
  const result = await studentsService.createStudent(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateStudent = asyncHandler(async (req, res) => {
  const result = await studentsService.updateStudent(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const deactivateStudent = asyncHandler(async (req, res) => {
  const result = await studentsService.deactivateStudent(req.params.id, buildRequestContext(req));
  return sendSuccess(res, result);
});

export const assignStudentClassroom = asyncHandler(async (req, res) => {
  const result = await studentsService.assignStudentToClassroom(
    req.params.id,
    req.body.classroomId,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const assignStudentParent = asyncHandler(async (req, res) => {
  const result = await studentsService.assignParentToStudent(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendCreated(res, result);
});

export const removeStudentParent = asyncHandler(async (req, res) => {
  await studentsService.removeParentFromStudent(
    req.params.id,
    req.params.parentProfileId,
    buildRequestContext(req),
  );
  return sendNoContent(res);
});

export const getStudentAcademicHistory = asyncHandler(async (req, res) => {
  const result = await studentsService.getStudentAcademicHistory(req.params.id);
  return sendSuccess(res, result);
});

/* ───────────────────────── C. Teacher Management ───────────────────────── */

export const listTeachers = asyncHandler(async (req, res) => {
  const { data, meta } = await teachersService.listTeachers(req.query);
  return sendSuccess(res, data, meta);
});

export const getTeacher = asyncHandler(async (req, res) => {
  const result = await teachersService.getTeacherById(req.params.id);
  return sendSuccess(res, result);
});

export const createTeacher = asyncHandler(async (req, res) => {
  const result = await teachersService.createTeacher(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateTeacher = asyncHandler(async (req, res) => {
  const result = await teachersService.updateTeacher(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const deactivateTeacher = asyncHandler(async (req, res) => {
  const result = await teachersService.deactivateTeacher(req.params.id, buildRequestContext(req));
  return sendSuccess(res, result);
});

export const assignTeacherClass = asyncHandler(async (req, res) => {
  const result = await teachersService.assignTeacherClassSubject(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendCreated(res, result);
});

export const assignTeacherSubjectsBulk = asyncHandler(async (req, res) => {
  const result = await teachersService.assignTeacherSubjectsBulk(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendCreated(res, result);
});

export const removeTeacherAssignment = asyncHandler(async (req, res) => {
  await teachersService.removeTeacherAssignment(
    req.params.id,
    req.params.assignmentId,
    buildRequestContext(req),
  );
  return sendNoContent(res);
});

export const getTeacherSchedule = asyncHandler(async (req, res) => {
  const result = await teachersService.getTeacherSchedule(req.params.id);
  return sendSuccess(res, result);
});

/* ───────────────────────── D. Class Management ───────────────────────── */

export const listClasses = asyncHandler(async (req, res) => {
  const { data, meta } = await classesService.listClasses(req.query);
  return sendSuccess(res, data, meta);
});

export const getClass = asyncHandler(async (req, res) => {
  const result = await classesService.getClassById(req.params.id);
  return sendSuccess(res, result);
});

export const createClass = asyncHandler(async (req, res) => {
  const result = await classesService.createClass(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateClass = asyncHandler(async (req, res) => {
  const result = await classesService.updateClass(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const assignClassStudents = asyncHandler(async (req, res) => {
  const result = await classesService.assignStudentsToClass(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const assignClassTeacher = asyncHandler(async (req, res) => {
  const result = await classesService.assignTeacherToClass(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendCreated(res, result);
});

export const upsertClassScheduleSlot = asyncHandler(async (req, res) => {
  const result = await classesService.upsertClassScheduleSlot(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendCreated(res, result);
});

export const deleteScheduleSlot = asyncHandler(async (req, res) => {
  await classesService.deleteScheduleSlot(req.params.id, buildRequestContext(req));
  return sendNoContent(res);
});

/* ───────────────────────── E. Subject Management ───────────────────────── */

export const listSubjects = asyncHandler(async (req, res) => {
  const { data, meta } = await classesService.listSubjects(req.query);
  return sendSuccess(res, data, meta);
});

export const getSubject = asyncHandler(async (req, res) => {
  const result = await classesService.getSubjectById(req.params.id);
  return sendSuccess(res, result);
});

export const createSubject = asyncHandler(async (req, res) => {
  const result = await classesService.createSubject(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateSubject = asyncHandler(async (req, res) => {
  const result = await classesService.updateSubject(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const assignSubject = asyncHandler(async (req, res) => {
  const result = await classesService.assignSubjectToTeacherAndClass(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendCreated(res, result);
});

/* ───────────────────────── F. Attendance Management ───────────────────────── */

export const listAttendance = asyncHandler(async (req, res) => {
  const { data, meta } = await academicsService.listAttendance(req.query);
  return sendSuccess(res, data, meta);
});

export const getAttendanceStatistics = asyncHandler(async (req, res) => {
  const result = await academicsService.getAttendanceStatistics(req.query);
  return sendSuccess(res, result);
});

export const recordAttendance = asyncHandler(async (req, res) => {
  const result = await academicsService.recordAttendance(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateAttendance = asyncHandler(async (req, res) => {
  const result = await academicsService.updateAttendance(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

/* ───────────────────────── G. Grades Management ───────────────────────── */

export const listGrades = asyncHandler(async (req, res) => {
  const { data, meta } = await academicsService.listGrades(req.query);
  return sendSuccess(res, data, meta);
});

export const getGradesSummary = asyncHandler(async (req, res) => {
  const result = await academicsService.getGradesSummary(req.query);
  return sendSuccess(res, result);
});

export const createGrade = asyncHandler(async (req, res) => {
  const result = await academicsService.createGrade(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateGrade = asyncHandler(async (req, res) => {
  const result = await academicsService.updateGrade(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const deleteGrade = asyncHandler(async (req, res) => {
  await academicsService.deleteGrade(req.params.id, buildRequestContext(req));
  return sendNoContent(res);
});

/* ───────────────────────── H. Homework Management ───────────────────────── */

export const listHomework = asyncHandler(async (req, res) => {
  const { data, meta } = await academicsService.listHomework(req.query);
  return sendSuccess(res, data, meta);
});

export const getHomework = asyncHandler(async (req, res) => {
  const result = await academicsService.getHomeworkById(req.params.id);
  return sendSuccess(res, result);
});

export const createHomework = asyncHandler(async (req, res) => {
  const result = await academicsService.createHomework(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateHomework = asyncHandler(async (req, res) => {
  const result = await academicsService.updateHomework(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const deleteHomework = asyncHandler(async (req, res) => {
  const force = req.query.force === 'true';
  await academicsService.deleteHomeworkSafely(
    req.params.id,
    { force },
    buildRequestContext(req),
  );
  return sendNoContent(res);
});

export const listHomeworkSubmissions = asyncHandler(async (req, res) => {
  const result = await academicsService.listHomeworkSubmissions(req.params.id);
  return sendSuccess(res, result);
});

export const updateHomeworkSubmission = asyncHandler(async (req, res) => {
  const result = await academicsService.gradeOrUpdateSubmission(
    req.params.id,
    req.params.submissionId,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

/* ───────────────────────── I. Announcements ───────────────────────── */

export const listAnnouncements = asyncHandler(async (req, res) => {
  const { data, meta } = await schoolService.listAnnouncements(req.query);
  return sendSuccess(res, data, meta);
});

export const getAnnouncement = asyncHandler(async (req, res) => {
  const result = await schoolService.getAnnouncementById(req.params.id);
  return sendSuccess(res, result);
});

export const createAnnouncement = asyncHandler(async (req, res) => {
  const result = await schoolService.createAnnouncement(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateAnnouncement = asyncHandler(async (req, res) => {
  const result = await schoolService.updateAnnouncement(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const publishAnnouncement = asyncHandler(async (req, res) => {
  const result = await schoolService.publishAnnouncement(req.params.id, buildRequestContext(req));
  return sendSuccess(res, result);
});

export const archiveAnnouncement = asyncHandler(async (req, res) => {
  const result = await schoolService.archiveAnnouncement(req.params.id, buildRequestContext(req));
  return sendSuccess(res, result);
});

export const deleteAnnouncement = asyncHandler(async (req, res) => {
  await schoolService.deleteAnnouncement(req.params.id, buildRequestContext(req));
  return sendNoContent(res);
});

/* ───────────────────────── J. Finance & Payments ───────────────────────── */

export const listPayments = asyncHandler(async (req, res) => {
  const { data, meta } = await schoolService.listPayments(req.query);
  return sendSuccess(res, data, meta);
});

export const getPayment = asyncHandler(async (req, res) => {
  const result = await schoolService.getPaymentById(req.params.id);
  return sendSuccess(res, result);
});

export const createPayment = asyncHandler(async (req, res) => {
  const result = await schoolService.createPayment(req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const settlePayment = asyncHandler(async (req, res) => {
  const result = await schoolService.settlePayment(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const updatePayment = asyncHandler(async (req, res) => {
  const result = await schoolService.updatePayment(
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const getFinanceSummary = asyncHandler(async (req, res) => {
  const result = await schoolService.getFinanceSummary(req.query);
  return sendSuccess(res, result);
});

/* ───────────────────────── K. Dashboard & L. Settings ───────────────────────── */

export const getDashboardOverview = asyncHandler(async (req, res) => {
  const result = await schoolService.getAdminDashboardOverview();
  return sendSuccess(res, result);
});

export const getSettings = asyncHandler(async (req, res) => {
  const result = await schoolService.getSchoolSettings();
  return sendSuccess(res, result);
});

export const updateSettings = asyncHandler(async (req, res) => {
  const result = await schoolService.updateSchoolSettings(req.body, buildRequestContext(req));
  return sendSuccess(res, result);
});
