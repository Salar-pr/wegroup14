/**
 * Teacher module — Business logic & resource-scoped academic operations.
 */
import { prisma } from '../../../config/database.js';
import { forbidden, notFound } from '../../../errors/AppError.js';
import {
  CLASSROOM_SUMMARY_SELECT,
  COMPACT_USER_SELECT,
  paginateResult,
  SAFE_USER_SELECT,
  SUBJECT_SELECT,
  toSkipTake,
  toUtcDateOnly,
} from '../../admin/repositories/projections.js';
import * as academicsService from '../../admin/services/academics.service.js';
import * as schoolService from '../../admin/services/school.service.js';
import {
  formatAnnouncement,
  getAnnouncementForAudience,
  listAnnouncementsForAudience,
} from '../../common/announcements.js';
import {
  assertTeacherAssignedToClassroom,
  assertTeacherAssignedToClassSubject,
  assertTeacherCanEditAttendance,
  assertTeacherCanEditGrade,
  assertTeacherCanReadStudent,
  assertTeacherOwnsHomework,
  resolveTeacherContext,
} from '../policies/teacher.policies.js';

export async function getOwnProfile(auth) {
  const profile = await prisma.teacherProfile.findUnique({
    where: { userId: auth.userId },
    include: {
      user: { select: SAFE_USER_SELECT },
      homeroomClasses: { select: CLASSROOM_SUMMARY_SELECT },
      assignments: {
        include: {
          classroom: { select: CLASSROOM_SUMMARY_SELECT },
          subject: { select: SUBJECT_SELECT },
        },
      },
    },
  });
  if (!profile) throw notFound('پروفایل معلم یافت نشد.');

  const subjectMap = new Map();
  const classMap = new Map();
  for (const hc of profile.homeroomClasses) classMap.set(hc.id, hc);
  for (const tc of profile.assignments) {
    subjectMap.set(tc.subject.id, tc.subject);
    classMap.set(tc.classroom.id, tc.classroom);
  }

  return {
    id: profile.id,
    employeeCode: profile.employeeCode,
    specialty: profile.specialty,
    status: profile.status,
    hiredAt: profile.hiredAt,
    user: profile.user,
    homeroomClassrooms: profile.homeroomClasses,
    subjects: [...subjectMap.values()],
    assignedClassroomsCount: classMap.size,
  };
}

export async function listAssignedClasses(auth) {
  const ctx = await resolveTeacherContext(auth);
  if (ctx.assignedClassroomIds.length === 0) return [];

  const classes = await prisma.classroom.findMany({
    where: { id: { in: ctx.assignedClassroomIds } },
    include: {
      _count: {
        select: { students: { where: { enrollmentStatus: 'ACTIVE' } } },
      },
      assignments: {
        where: { teacherProfileId: ctx.teacherProfileId },
        include: { subject: { select: SUBJECT_SELECT } },
      },
    },
    orderBy: [{ academicYear: 'desc' }, { name: 'asc' }],
  });

  return classes.map((cls) => ({
    id: cls.id,
    name: cls.name,
    academicYear: cls.academicYear,
    gradeLevel: cls.gradeLevel,
    fieldOfStudy: cls.fieldOfStudy,
    room: cls.room,
    capacity: cls.capacity,
    studentCount: cls._count.students,
    isHomeroom: cls.homeroomTeacherId === ctx.teacherProfileId,
    subjectsTaught: cls.assignments.map((tc) => tc.subject),
  }));
}

export async function getAssignedClassDetail(auth, classroomId) {
  const ctx = await assertTeacherAssignedToClassroom(auth, classroomId);

  const cls = await prisma.classroom.findUnique({
    where: { id: classroomId },
    include: {
      students: {
        where: { user: { deletedAt: null } },
        include: { user: { select: COMPACT_USER_SELECT } },
        orderBy: [{ studentCode: 'asc' }],
      },
      assignments: {
        where: { teacherProfileId: ctx.teacherProfileId },
        include: { subject: { select: SUBJECT_SELECT } },
      },
      schedules: {
        where: { teacherProfileId: ctx.teacherProfileId },
        include: { subject: { select: SUBJECT_SELECT } },
        orderBy: [{ dayOfWeek: 'asc' }, { period: 'asc' }],
      },
    },
  });
  if (!cls) throw notFound('کلاس مورد نظر یافت نشد.');

  return {
    id: cls.id,
    name: cls.name,
    academicYear: cls.academicYear,
    gradeLevel: cls.gradeLevel,
    fieldOfStudy: cls.fieldOfStudy,
    room: cls.room,
    capacity: cls.capacity,
    isHomeroom: cls.homeroomTeacherId === ctx.teacherProfileId,
    subjectsTaught: cls.assignments.map((tc) => tc.subject),
    students: cls.students.map((s) => ({
      id: s.id,
      studentCode: s.studentCode,
      gradeLevel: s.gradeLevel,
      fieldOfStudy: s.fieldOfStudy,
      enrollmentStatus: s.enrollmentStatus,
      user: s.user,
    })),
    myScheduleInClass: cls.schedules,
  };
}

export async function listAssignedStudents(auth, query) {
  const ctx = await resolveTeacherContext(auth);
  const { page, pageSize, classroomId, search } = query;

  if (classroomId && !ctx.assignedClassroomIds.includes(classroomId)) {
    throw forbidden('شما به دانش‌آموزان این کلاس دسترسی ندارید.');
  }

  if (ctx.assignedClassroomIds.length === 0) {
    return paginateResult({ items: [], totalItems: 0, page, pageSize });
  }

  const where = {
    classroomId: classroomId ? classroomId : { in: ctx.assignedClassroomIds },
    user: { deletedAt: null },
  };

  if (search) {
    where.OR = [
      { studentCode: { contains: search, mode: 'insensitive' } },
      { user: { firstName: { contains: search, mode: 'insensitive' } } },
      { user: { lastName: { contains: search, mode: 'insensitive' } } },
      { user: { nationalId: { contains: search } } },
    ];
  }

  const { skip, take } = toSkipTake({ page, pageSize });
  const [rows, totalItems] = await Promise.all([
    prisma.studentProfile.findMany({
      where,
      include: {
        user: { select: COMPACT_USER_SELECT },
        classroom: { select: CLASSROOM_SUMMARY_SELECT },
      },
      orderBy: [{ studentCode: 'asc' }],
      skip,
      take,
    }),
    prisma.studentProfile.count({ where }),
  ]);

  return paginateResult({
    items: rows.map((s) => ({
      id: s.id,
      studentCode: s.studentCode,
      gradeLevel: s.gradeLevel,
      fieldOfStudy: s.fieldOfStudy,
      enrollmentStatus: s.enrollmentStatus,
      classroom: s.classroom,
      user: s.user,
    })),
    totalItems,
    page,
    pageSize,
  });
}

export async function getAssignedStudentDetail(auth, studentProfileId) {
  const { ctx } = await assertTeacherCanReadStudent(auth, studentProfileId);

  const student = await prisma.studentProfile.findUnique({
    where: { id: studentProfileId },
    include: {
      user: { select: COMPACT_USER_SELECT },
      classroom: { select: CLASSROOM_SUMMARY_SELECT },
      grades: {
        where: { teacherProfileId: ctx.teacherProfileId },
        include: { subject: { select: SUBJECT_SELECT } },
        orderBy: { recordedAt: 'desc' },
      },
      attendance: {
        where: { classroomId: { in: ctx.assignedClassroomIds } },
        orderBy: { attendanceDate: 'desc' },
        take: 30,
      },
    },
  });
  if (!student) throw notFound('دانش‌آموز مورد نظر یافت نشد.');

  return {
    id: student.id,
    studentCode: student.studentCode,
    gradeLevel: student.gradeLevel,
    fieldOfStudy: student.fieldOfStudy,
    enrollmentStatus: student.enrollmentStatus,
    user: student.user,
    classroom: student.classroom,
    myRecordedGrades: student.grades.map((g) => ({
      id: g.id,
      title: g.title,
      type: g.type,
      score: Number(g.score),
      maxScore: Number(g.maxScore),
      coefficient: g.coefficient,
      recordedAt: g.recordedAt,
      subject: g.subject,
    })),
    recentAttendance: student.attendance,
  };
}

export async function listAssignedSubjects(auth) {
  const ctx = await resolveTeacherContext(auth);
  const rows = await prisma.teacherClass.findMany({
    where: { teacherProfileId: ctx.teacherProfileId },
    include: {
      subject: { select: SUBJECT_SELECT },
      classroom: { select: CLASSROOM_SUMMARY_SELECT },
    },
    orderBy: [{ subject: { code: 'asc' } }],
  });

  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.subject.id)) {
      grouped.set(row.subject.id, {
        ...row.subject,
        classrooms: [],
      });
    }
    grouped.get(row.subject.id).classrooms.push(row.classroom);
  }

  return [...grouped.values()];
}

export async function getOwnSchedule(auth) {
  const ctx = await resolveTeacherContext(auth);
  const slots = await prisma.schedule.findMany({
    where: { teacherProfileId: ctx.teacherProfileId },
    include: {
      classroom: { select: CLASSROOM_SUMMARY_SELECT },
      subject: { select: SUBJECT_SELECT },
    },
    orderBy: [{ dayOfWeek: 'asc' }, { period: 'asc' }],
  });
  return slots;
}

/* ───────────────────────── Attendance ───────────────────────── */

export async function listAttendance(auth, query) {
  const ctx = await resolveTeacherContext(auth);
  const { page, pageSize, classroomId, studentProfileId, status, date, from, to } = query;

  if (classroomId && !ctx.assignedClassroomIds.includes(classroomId)) {
    throw forbidden('شما به حضور و غیاب این کلاس دسترسی ندارید.');
  }
  if (studentProfileId) {
    await assertTeacherCanReadStudent(auth, studentProfileId);
  }

  if (ctx.assignedClassroomIds.length === 0) {
    return paginateResult({ items: [], totalItems: 0, page, pageSize });
  }

  const where = {
    classroomId: classroomId ? classroomId : { in: ctx.assignedClassroomIds },
  };
  if (studentProfileId) where.studentProfileId = studentProfileId;
  if (status) where.status = status;
  if (date) {
    where.attendanceDate = toUtcDateOnly(date);
  } else if (from || to) {
    where.attendanceDate = {};
    if (from) where.attendanceDate.gte = toUtcDateOnly(from);
    if (to) where.attendanceDate.lte = toUtcDateOnly(to);
  }

  const { skip, take } = toSkipTake({ page, pageSize });
  const [rows, totalItems] = await Promise.all([
    prisma.attendance.findMany({
      where,
      include: {
        studentProfile: {
          select: { id: true, studentCode: true, user: { select: COMPACT_USER_SELECT } },
        },
        classroom: { select: CLASSROOM_SUMMARY_SELECT },
        subject: { select: SUBJECT_SELECT },
      },
      orderBy: [{ attendanceDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.attendance.count({ where }),
  ]);

  return paginateResult({ items: rows, totalItems, page, pageSize });
}

export async function recordAttendance(auth, payload, context = {}) {
  if (payload.subjectId) {
    await assertTeacherAssignedToClassSubject(auth, {
      classroomId: payload.classroomId,
      subjectId: payload.subjectId,
    });
  } else {
    await assertTeacherAssignedToClassroom(auth, payload.classroomId);
  }

  return academicsService.recordAttendance(payload, {
    ...context,
    actorId: auth.userId,
  });
}

export async function updateAttendance(auth, attendanceId, data, context = {}) {
  await assertTeacherCanEditAttendance(auth, attendanceId);
  return academicsService.updateAttendance(attendanceId, data, {
    ...context,
    actorId: auth.userId,
  });
}

/* ───────────────────────── Grades ───────────────────────── */

export async function listGrades(auth, query) {
  const ctx = await resolveTeacherContext(auth);
  const { page, pageSize, classroomId, subjectId, studentProfileId, type } = query;

  if (classroomId && !ctx.assignedClassroomIds.includes(classroomId)) {
    throw forbidden('شما به نمرات این کلاس دسترسی ندارید.');
  }
  if (classroomId && subjectId) {
    await assertTeacherAssignedToClassSubject(auth, { classroomId, subjectId });
  }
  if (studentProfileId) {
    await assertTeacherCanReadStudent(auth, studentProfileId);
  }

  return academicsService.listGrades({
    page,
    pageSize,
    classroomId,
    subjectId,
    studentProfileId,
    teacherProfileId: ctx.teacherProfileId,
    type,
  });
}

export async function createGrade(auth, data, context = {}) {
  const ctx = await assertTeacherAssignedToClassSubject(auth, {
    classroomId: data.classroomId,
    subjectId: data.subjectId,
  });

  return academicsService.createGrade(
    {
      ...data,
      teacherProfileId: ctx.teacherProfileId,
    },
    {
      ...context,
      actorId: auth.userId,
    },
  );
}

export async function updateGrade(auth, gradeId, data, context = {}) {
  await assertTeacherCanEditGrade(auth, gradeId);
  return academicsService.updateGrade(gradeId, data, {
    ...context,
    actorId: auth.userId,
  });
}

/* ───────────────────────── Homework & Submissions ───────────────────────── */

export async function listHomework(auth, query) {
  const ctx = await resolveTeacherContext(auth);
  const { page, pageSize, classroomId, subjectId } = query;

  if (classroomId && !ctx.assignedClassroomIds.includes(classroomId)) {
    throw forbidden('شما به تکالیف این کلاس دسترسی ندارید.');
  }

  return academicsService.listHomework({
    page,
    pageSize,
    classroomId,
    subjectId,
    teacherProfileId: ctx.teacherProfileId,
  });
}

export async function getHomeworkDetail(auth, homeworkId) {
  await assertTeacherOwnsHomework(auth, homeworkId);
  return academicsService.getHomeworkById(homeworkId);
}

export async function createHomework(auth, data, context = {}) {
  const ctx = await assertTeacherAssignedToClassSubject(auth, {
    classroomId: data.classroomId,
    subjectId: data.subjectId,
  });

  return academicsService.createHomework(
    {
      ...data,
      teacherProfileId: ctx.teacherProfileId,
    },
    {
      ...context,
      actorId: auth.userId,
    },
  );
}

export async function updateHomework(auth, homeworkId, data, context = {}) {
  await assertTeacherOwnsHomework(auth, homeworkId);
  return academicsService.updateHomework(homeworkId, data, {
    ...context,
    actorId: auth.userId,
  });
}

export async function listHomeworkSubmissions(auth, homeworkId) {
  await assertTeacherOwnsHomework(auth, homeworkId);
  return academicsService.listHomeworkSubmissions(homeworkId);
}

export async function gradeHomeworkSubmission(auth, homeworkId, submissionId, data, context = {}) {
  await assertTeacherOwnsHomework(auth, homeworkId);
  return academicsService.gradeOrUpdateSubmission(homeworkId, submissionId, data, {
    ...context,
    actorId: auth.userId,
  });
}

/* ───────────────────────── Announcements ───────────────────────── */

export async function listAnnouncements(auth) {
  const ctx = await resolveTeacherContext(auth);

  const [audienceItems, ownAuthored] = await Promise.all([
    listAnnouncementsForAudience('TEACHERS', ctx.assignedClassroomIds),
    prisma.announcement.findMany({
      where: {
        authorUserId: auth.userId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      include: {
        author: { select: { id: true, firstName: true, lastName: true, role: true } },
        audiences: { select: { audience: true } },
        classrooms: { select: { classroom: { select: { id: true, name: true } } } },
      },
      orderBy: [{ isPinned: 'desc' }, { publishedAt: 'desc' }],
    }),
  ]);

  const mergedMap = new Map();
  for (const item of audienceItems) mergedMap.set(item.id, item);
  for (const item of ownAuthored) {
    if (!mergedMap.has(item.id)) {
      mergedMap.set(item.id, formatAnnouncement(item));
    }
  }

  return [...mergedMap.values()];
}

export async function getAnnouncementDetail(auth, id) {
  const ctx = await resolveTeacherContext(auth);

  const raw = await prisma.announcement.findUnique({
    where: { id },
    include: {
      author: { select: { id: true, firstName: true, lastName: true, role: true } },
      audiences: { select: { audience: true } },
      classrooms: { select: { classroom: { select: { id: true, name: true } } } },
    },
  });
  if (!raw) throw notFound('اطلاعیه یافت نشد.');

  if (raw.authorUserId === auth.userId) {
    return formatAnnouncement(raw);
  }

  return getAnnouncementForAudience(id, 'TEACHERS', ctx.assignedClassroomIds);
}

export async function createClassAnnouncement(auth, data, context = {}) {
  const ctx = await resolveTeacherContext(auth);
  const uniqueClassroomIds = [...new Set(data.classroomIds)];

  const unauthorizedClass = uniqueClassroomIds.find(
    (cid) => !ctx.assignedClassroomIds.includes(cid),
  );
  if (unauthorizedClass) {
    throw forbidden('شما فقط مجاز به انتشار اطلاعیه برای کلاس‌های تخصیص‌یافته خود هستید.');
  }

  const audiences = data.includeParents ? ['STUDENTS', 'PARENTS'] : ['STUDENTS'];

  return schoolService.createAnnouncement(
    {
      title: data.title,
      body: data.body,
      priority: data.priority ?? 'NORMAL',
      isPinned: false,
      audiences,
      classroomIds: uniqueClassroomIds,
      expiresAt: data.expiresAt ?? null,
    },
    {
      ...context,
      actorId: auth.userId,
    },
  );
}
