/**
 * Teacher module — HTTP controllers.
 */
import { asyncHandler } from '../../../utils/asyncHandler.js';
import { sendCreated, sendSuccess } from '../../../utils/response.js';
import * as teacherService from '../services/teacher.service.js';

function buildRequestContext(req) {
  return {
    actorId: req.auth?.userId ?? null,
    ipAddress: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
  };
}

export const getProfile = asyncHandler(async (req, res) => {
  const result = await teacherService.getOwnProfile(req.auth);
  return sendSuccess(res, result);
});

export const listClasses = asyncHandler(async (req, res) => {
  const result = await teacherService.listAssignedClasses(req.auth);
  return sendSuccess(res, result);
});

export const getClassDetail = asyncHandler(async (req, res) => {
  const result = await teacherService.getAssignedClassDetail(req.auth, req.params.id);
  return sendSuccess(res, result);
});

export const listStudents = asyncHandler(async (req, res) => {
  const { data, meta } = await teacherService.listAssignedStudents(req.auth, req.query);
  return sendSuccess(res, data, meta);
});

export const getStudentDetail = asyncHandler(async (req, res) => {
  const result = await teacherService.getAssignedStudentDetail(req.auth, req.params.id);
  return sendSuccess(res, result);
});

export const listSubjects = asyncHandler(async (req, res) => {
  const result = await teacherService.listAssignedSubjects(req.auth);
  return sendSuccess(res, result);
});

export const getSchedule = asyncHandler(async (req, res) => {
  const result = await teacherService.getOwnSchedule(req.auth);
  return sendSuccess(res, result);
});

/* ───────────────────────── Attendance ───────────────────────── */

export const listAttendance = asyncHandler(async (req, res) => {
  const { data, meta } = await teacherService.listAttendance(req.auth, req.query);
  return sendSuccess(res, data, meta);
});

export const recordAttendance = asyncHandler(async (req, res) => {
  const result = await teacherService.recordAttendance(
    req.auth,
    req.body,
    buildRequestContext(req),
  );
  return sendCreated(res, result);
});

export const updateAttendance = asyncHandler(async (req, res) => {
  const result = await teacherService.updateAttendance(
    req.auth,
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

/* ───────────────────────── Grades ───────────────────────── */

export const listGrades = asyncHandler(async (req, res) => {
  const { data, meta } = await teacherService.listGrades(req.auth, req.query);
  return sendSuccess(res, data, meta);
});

export const createGrade = asyncHandler(async (req, res) => {
  const result = await teacherService.createGrade(req.auth, req.body, buildRequestContext(req));
  return sendCreated(res, result);
});

export const updateGrade = asyncHandler(async (req, res) => {
  const result = await teacherService.updateGrade(
    req.auth,
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

/* ───────────────────────── Homework ───────────────────────── */

export const listHomework = asyncHandler(async (req, res) => {
  const { data, meta } = await teacherService.listHomework(req.auth, req.query);
  return sendSuccess(res, data, meta);
});

export const getHomeworkDetail = asyncHandler(async (req, res) => {
  const result = await teacherService.getHomeworkDetail(req.auth, req.params.id);
  return sendSuccess(res, result);
});

export const createHomework = asyncHandler(async (req, res) => {
  const result = await teacherService.createHomework(
    req.auth,
    req.body,
    buildRequestContext(req),
  );
  return sendCreated(res, result);
});

export const updateHomework = asyncHandler(async (req, res) => {
  const result = await teacherService.updateHomework(
    req.auth,
    req.params.id,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

export const listHomeworkSubmissions = asyncHandler(async (req, res) => {
  const result = await teacherService.listHomeworkSubmissions(req.auth, req.params.id);
  return sendSuccess(res, result);
});

export const gradeHomeworkSubmission = asyncHandler(async (req, res) => {
  const result = await teacherService.gradeHomeworkSubmission(
    req.auth,
    req.params.id,
    req.params.submissionId,
    req.body,
    buildRequestContext(req),
  );
  return sendSuccess(res, result);
});

/* ───────────────────────── Announcements ───────────────────────── */

export const listAnnouncements = asyncHandler(async (req, res) => {
  const result = await teacherService.listAnnouncements(req.auth);
  return sendSuccess(res, result);
});

export const getAnnouncementDetail = asyncHandler(async (req, res) => {
  const result = await teacherService.getAnnouncementDetail(req.auth, req.params.id);
  return sendSuccess(res, result);
});

export const createAnnouncement = asyncHandler(async (req, res) => {
  const result = await teacherService.createClassAnnouncement(
    req.auth,
    req.body,
    buildRequestContext(req),
  );
  return sendCreated(res, result);
});
