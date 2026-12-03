/**
 * Parent module — business logic.
 *
 * IMPORTANT: every function that takes a `studentId` from a URL param MUST
 * call `assertStudentReadAccess` first. A parent must never reach a student
 * outside their own `ParentStudent` links by editing the URL.
 */
import { prisma } from '../../config/database.js';
import { notFound } from '../../errors/AppError.js';
import {
  assertStudentReadAccess,
  getParentChildStudentIds,
  getParentProfileIdByUserId,
} from '../../policies/index.js';
import { listAnnouncementsForAudience } from '../common/announcements.js';
import {
  getAttendance,
  getClassSchedule,
  getGrades,
  getHomeworkList,
  getStudentProfile,
} from '../student/student.service.js';

const USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  nationalId: true,
  email: true,
  phone: true,
};

const CLASSROOM_SELECT = { id: true, name: true, gradeLevel: true, fieldOfStudy: true };

export async function getOwnParentProfileId(userId) {
  const id = await getParentProfileIdByUserId(userId);
  if (!id) throw notFound('پروفایل ولی برای این حساب یافت نشد.');
  return id;
}

export async function getParentProfile(userId) {
  const profile = await prisma.parentProfile.findUnique({
    where: { userId },
    include: {
      user: { select: USER_SELECT },
      children: {
        include: {
          studentProfile: {
            include: { user: { select: USER_SELECT }, classroom: { select: CLASSROOM_SELECT } },
          },
        },
      },
    },
  });
  if (!profile) throw notFound('پروفایل ولی یافت نشد.');

  return {
    id: profile.id,
    occupation: profile.occupation,
    address: profile.address,
    user: profile.user,
    children: profile.children.map((link) => ({
      relation: link.relation,
      isPrimary: link.isPrimary,
      student: {
        id: link.studentProfile.id,
        studentCode: link.studentProfile.studentCode,
        gradeLevel: link.studentProfile.gradeLevel,
        fieldOfStudy: link.studentProfile.fieldOfStudy,
        user: link.studentProfile.user,
        classroom: link.studentProfile.classroom,
      },
    })),
  };
}

export async function listChildren(userId) {
  const profile = await getParentProfile(userId);
  return profile.children;
}

async function getChildClassroomId(studentId) {
  const student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    select: { classroomId: true },
  });
  if (!student) throw notFound('دانش‌آموز یافت نشد.');
  return student.classroomId;
}

export async function getChildDetail(auth, studentId) {
  await assertStudentReadAccess(auth, studentId);
  return getStudentProfile(studentId);
}

export async function getChildGrades(auth, studentId, filters) {
  await assertStudentReadAccess(auth, studentId);
  return getGrades(studentId, filters);
}

export async function getChildAttendance(auth, studentId, filters) {
  await assertStudentReadAccess(auth, studentId);
  return getAttendance(studentId, filters);
}

export async function getChildHomework(auth, studentId, filters) {
  await assertStudentReadAccess(auth, studentId);
  const classroomId = await getChildClassroomId(studentId);
  return getHomeworkList(studentId, classroomId, filters);
}

export async function getChildSchedule(auth, studentId) {
  await assertStudentReadAccess(auth, studentId);
  const classroomId = await getChildClassroomId(studentId);
  return getClassSchedule(classroomId);
}

export async function getChildFinance(auth, studentId) {
  await assertStudentReadAccess(auth, studentId);
  const payments = await prisma.payment.findMany({
    where: { studentProfileId: studentId },
    orderBy: { dueDate: 'desc' },
  });
  const outstandingBalance = payments
    .filter((payment) => payment.status === 'PENDING' || payment.status === 'OVERDUE')
    .reduce((sum, payment) => sum + Number(payment.amount), 0);

  return { payments, outstandingBalance };
}

export async function getAnnouncementsForParent(userId) {
  const childIds = await getParentChildStudentIds(userId);
  let classroomIds = [];
  if (childIds.length > 0) {
    const children = await prisma.studentProfile.findMany({
      where: { id: { in: childIds } },
      select: { classroomId: true },
    });
    classroomIds = children.map((child) => child.classroomId).filter(Boolean);
  }
  return listAnnouncementsForAudience('PARENTS', classroomIds);
}
