import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import * as studentService from './student.service.js';

export const getProfile = asyncHandler(async (req, res) => {
  const { id } = await studentService.getOwnStudentContext(req.auth.userId);
  const profile = await studentService.getStudentProfile(id);
  return sendSuccess(res, profile);
});

export const getSchedule = asyncHandler(async (req, res) => {
  const { classroomId } = await studentService.getOwnStudentContext(req.auth.userId);
  const schedule = await studentService.getClassSchedule(classroomId);
  return sendSuccess(res, schedule);
});

export const getGrades = asyncHandler(async (req, res) => {
  const { id } = await studentService.getOwnStudentContext(req.auth.userId);
  const result = await studentService.getGrades(id, req.query);
  return sendSuccess(res, result);
});

export const getAttendance = asyncHandler(async (req, res) => {
  const { id } = await studentService.getOwnStudentContext(req.auth.userId);
  const result = await studentService.getAttendance(id, req.query);
  return sendSuccess(res, result);
});

export const getHomeworkListHandler = asyncHandler(async (req, res) => {
  const { id, classroomId } = await studentService.getOwnStudentContext(req.auth.userId);
  const items = await studentService.getHomeworkList(id, classroomId, req.query);
  return sendSuccess(res, items);
});

export const getHomeworkDetailHandler = asyncHandler(async (req, res) => {
  const { id, classroomId } = await studentService.getOwnStudentContext(req.auth.userId);
  const homework = await studentService.getHomeworkDetail(req.params.id, id, classroomId);
  return sendSuccess(res, homework);
});

export const submitHomeworkHandler = asyncHandler(async (req, res) => {
  const { id, classroomId } = await studentService.getOwnStudentContext(req.auth.userId);
  const submission = await studentService.submitHomework({
    homeworkId: req.params.id,
    studentProfileId: id,
    classroomId,
  });
  return sendCreated(res, submission);
});

export const getAnnouncementsHandler = asyncHandler(async (req, res) => {
  const { classroomId } = await studentService.getOwnStudentContext(req.auth.userId);
  const announcements = await studentService.getAnnouncementsForStudent(classroomId);
  return sendSuccess(res, announcements);
});

export const getAnnouncementDetailHandler = asyncHandler(async (req, res) => {
  const { classroomId } = await studentService.getOwnStudentContext(req.auth.userId);
  const announcement = await studentService.getAnnouncementDetailForStudent(req.params.id, classroomId);
  return sendSuccess(res, announcement);
});
