import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import * as parentService from './parent.service.js';

export const getProfile = asyncHandler(async (req, res) => {
  const profile = await parentService.getParentProfile(req.auth.userId);
  return sendSuccess(res, profile);
});

export const getChildren = asyncHandler(async (req, res) => {
  const children = await parentService.listChildren(req.auth.userId);
  return sendSuccess(res, children);
});

export const getChildDetail = asyncHandler(async (req, res) => {
  const child = await parentService.getChildDetail(req.auth, req.params.studentId);
  return sendSuccess(res, child);
});

export const getChildGrades = asyncHandler(async (req, res) => {
  const result = await parentService.getChildGrades(req.auth, req.params.studentId, req.query);
  return sendSuccess(res, result);
});

export const getChildAttendance = asyncHandler(async (req, res) => {
  const result = await parentService.getChildAttendance(req.auth, req.params.studentId, req.query);
  return sendSuccess(res, result);
});

export const getChildHomework = asyncHandler(async (req, res) => {
  const result = await parentService.getChildHomework(req.auth, req.params.studentId, req.query);
  return sendSuccess(res, result);
});

export const getChildSchedule = asyncHandler(async (req, res) => {
  const result = await parentService.getChildSchedule(req.auth, req.params.studentId);
  return sendSuccess(res, result);
});

export const getChildFinance = asyncHandler(async (req, res) => {
  const result = await parentService.getChildFinance(req.auth, req.params.studentId);
  return sendSuccess(res, result);
});

export const getAnnouncements = asyncHandler(async (req, res) => {
  const announcements = await parentService.getAnnouncementsForParent(req.auth.userId);
  return sendSuccess(res, announcements);
});
