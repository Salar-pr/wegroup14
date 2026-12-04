/**
 * Student module - business logic.
 *
 * Every function takes an already-resolved `studentProfileId` (or derives it
 * from the authenticated user id via `getOwnStudentContext`). Callers must
 * never accept a student profile id from the request body/query - only from
 * the authenticated session (student) or from a policy-checked URL param
 * (parent module, see `parent.service.js`).
 */
import { prisma } from '../../config/database.js';
import { conflict, forbidden, notFound } from '../../errors/AppError.js';
import { computeAttendanceStats, computeOverallAverage, computeSubjectAverages } from '../common/academic.js';
import { getAnnouncementForAudience, listAnnouncementsForAudience } from '../common/announcements.js';

const USER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  nationalId: true,
  email: true,
  phone: true,
};

const SUBJECT_SELECT = { id: true, name: true, code: true };

/** Resolves {id, classroomId} for the authenticated student - cheap, no joins. */
export async function getOwnStudentContext(userId) {
  const profile = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true, classroomId: true },
  });
  if (!profile) throw notFound('پروفایل دانش‌آموزی برای این حساب یافت نشد.');
  return profile;
}

export async function getStudentProfile(studentProfileId) {
  const profile = await prisma.studentProfile.findUnique({
    where: { id: studentProfileId },
    include: {
      user: { select: USER_SELECT },
      classroom: {
        include: {
          homeroomTeacher: { include: { user: { select: USER_SELECT } } },
        },
      },
      parents: {
        include: { parentProfile: { include: { user: { select: USER_SELECT } } } },
      },
    },
  });
  if (!profile) throw notFound('دانش‌آموز یافت نشد.');

  return {
    id: profile.id,
    studentCode: profile.studentCode,
    gradeLevel: profile.gradeLevel,
    fieldOfStudy: profile.fieldOfStudy,
    enrollmentStatus: profile.enrollmentStatus,
    gpa: profile.gpa,
    enrolledAt: profile.enrolledAt,
    user: profile.user,
    classroom: profile.classroom
      ? {
          id: profile.classroom.id,
          name: profile.classroom.name,
          gradeLevel: profile.classroom.gradeLevel,
          fieldOfStudy: profile.classroom.fieldOfStudy,
          room: profile.classroom.room,
          academicYear: profile.classroom.academicYear,
          homeroomTeacher: profile.classroom.homeroomTeacher
            ? { id: profile.classroom.homeroomTeacher.id, user: profile.classroom.homeroomTeacher.user }
            : null,
        }
      : null,
    // Parent contact info is always permitted for the student's own linked guardians.
    parents: profile.parents.map((link) => ({
      relation: link.relation,
      isPrimary: link.isPrimary,
      contact: link.parentProfile.user,
    })),
  };
}

export async function getClassSchedule(classroomId) {
  if (!classroomId) return [];
  const schedules = await prisma.schedule.findMany({
    where: { classroomId },
    include: {
      subject: { select: SUBJECT_SELECT },
      teacherProfile: { include: { user: { select: USER_SELECT } } },
    },
    orderBy: [{ dayOfWeek: 'asc' }, { period: 'asc' }],
  });

  return schedules.map((entry) => ({
    id: entry.id,
    dayOfWeek: entry.dayOfWeek,
    period: entry.period,
    startsAt: entry.startsAt,
    endsAt: entry.endsAt,
    room: entry.room,
    subject: entry.subject,
    teacher: entry.teacherProfile.user,
  }));
}

export async function getGrades(studentProfileId, filters = {}) {
  const where = { studentProfileId };
  if (filters.subjectId) where.subjectId = filters.subjectId;

  const grades = await prisma.grade.findMany({
    where,
    include: { subject: { select: SUBJECT_SELECT } },
    orderBy: { recordedAt: 'desc' },
  });

  const subjectAverages = computeSubjectAverages(grades);
  const overallAverage = computeOverallAverage(subjectAverages);

  return {
    grades: grades.map((grade) => ({
      id: grade.id,
      title: grade.title,
      type: grade.type,
      score: grade.score,
      maxScore: grade.maxScore,
      coefficient: grade.coefficient,
      recordedAt: grade.recordedAt,
      subject: grade.subject,
    })),
    subjectAverages,
    overallAverage,
  };
}

export async function getAttendance(studentProfileId, filters = {}) {
  const where = { studentProfileId };
  if (filters.from || filters.to) {
    where.attendanceDate = {};
    if (filters.from) where.attendanceDate.gte = filters.from;
    if (filters.to) where.attendanceDate.lte = filters.to;
  }

  const records = await prisma.attendance.findMany({
    where,
    include: { subject: { select: SUBJECT_SELECT } },
    orderBy: { attendanceDate: 'desc' },
  });

  return {
    records: records.map((record) => ({
      id: record.id,
      date: record.attendanceDate,
      status: record.status,
      note: record.note,
      subject: record.subject,
    })),
    stats: computeAttendanceStats(records),
  };
}

function formatHomework(homework) {
  return {
    id: homework.id,
    title: homework.title,
    description: homework.description,
    subject: homework.subject,
    teacher: homework.teacherProfile.user,
    assignedAt: homework.assignedAt,
    dueDate: homework.dueDate,
    maxScore: homework.maxScore,
    submission: homework.submissions[0] ?? {
      status: 'PENDING',
      submittedAt: null,
      score: null,
      feedback: null,
    },
  };
}

export async function getHomeworkList(studentProfileId, classroomId, filters = {}) {
  if (!classroomId) return [];

  const homeworkItems = await prisma.homework.findMany({
    where: { classroomId },
    include: {
      subject: { select: SUBJECT_SELECT },
      teacherProfile: { include: { user: { select: USER_SELECT } } },
      submissions: {
        where: { studentProfileId },
        select: { status: true, submittedAt: true, score: true, feedback: true },
      },
    },
    orderBy: { dueDate: 'desc' },
  });

  let items = homeworkItems.map(formatHomework);
  if (filters.status) {
    items = items.filter((item) => item.submission.status === filters.status);
  }
  return items;
}

export async function getHomeworkDetail(homeworkId, studentProfileId, classroomId) {
  const homework = await prisma.homework.findUnique({
    where: { id: homeworkId },
    include: {
      subject: { select: SUBJECT_SELECT },
      teacherProfile: { include: { user: { select: USER_SELECT } } },
      submissions: {
        where: { studentProfileId },
        select: { status: true, submittedAt: true, score: true, feedback: true },
      },
    },
  });
  if (!homework) throw notFound('تکلیف یافت نشد.');
  if (!classroomId || homework.classroomId !== classroomId) {
    throw forbidden('شما به این تکلیف دسترسی ندارید.');
  }
  return formatHomework(homework);
}

/**
 * Records that the student submitted a homework. There is no file storage in
 * this product yet, so only lightweight metadata (answer text / attachment
 * name / note) is accepted - nothing is persisted as a stored file, and the
 * Prisma schema has no column for submission content, so only the
 * status/timestamp are durably recorded.
 */
export async function submitHomework({ homeworkId, studentProfileId, classroomId }) {
  const homework = await prisma.homework.findUnique({
    where: { id: homeworkId },
    select: {
      id: true,
      classroomId: true,
      dueDate: true,
      submissions: { where: { studentProfileId }, select: { status: true } },
    },
  });
  if (!homework) throw notFound('تکلیف یافت نشد.');
  if (!classroomId || homework.classroomId !== classroomId) {
    throw forbidden('شما فقط می‌توانید تکالیف کلاس خود را ارسال کنید.');
  }
  if (homework.submissions[0]?.status === 'GRADED') {
    throw conflict('این تکلیف نمره‌دهی شده و امکان ارسال دوباره ندارد.');
  }

  // dueDate is a DATE column (midnight UTC), so the whole due day is still on time.
  const deadline = new Date(homework.dueDate.getTime() + 24 * 60 * 60 * 1000);
  const now = new Date();
  const status = now >= deadline ? 'LATE' : 'SUBMITTED';

  const submission = await prisma.homeworkSubmission.upsert({
    where: { submission_homework_student_unique: { homeworkId, studentProfileId } },
    update: { status, submittedAt: now },
    create: { homeworkId, studentProfileId, status, submittedAt: now },
    select: { id: true, status: true, submittedAt: true, score: true, feedback: true },
  });
  return submission;
}

export async function getAnnouncementsForStudent(classroomId) {
  return listAnnouncementsForAudience('STUDENTS', classroomId ? [classroomId] : []);
}

export async function getAnnouncementDetailForStudent(announcementId, classroomId) {
  return getAnnouncementForAudience(announcementId, 'STUDENTS', classroomId ? [classroomId] : []);
}
