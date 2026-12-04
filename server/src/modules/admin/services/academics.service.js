/**
 * Admin — F. Attendance, G. Grades & H. Homework Services.
 */
import { prisma, withTransaction } from '../../../config/database.js';
import { badRequest, conflict, notFound } from '../../../errors/AppError.js';
import {
  computeAttendanceStats,
  computeOverallAverage,
  computeSubjectAverages,
} from '../../common/academic.js';
import {
  CLASSROOM_SUMMARY_SELECT,
  COMPACT_USER_SELECT,
  paginateResult,
  recordAdminAudit,
  round2,
  SUBJECT_SELECT,
  toSkipTake,
  toUtcDateOnly,
} from '../repositories/projections.js';

const ATTENDANCE_INCLUDE = {
  studentProfile: {
    select: {
      id: true,
      studentCode: true,
      classroomId: true,
      user: { select: COMPACT_USER_SELECT },
    },
  },
  classroom: { select: CLASSROOM_SUMMARY_SELECT },
  subject: { select: SUBJECT_SELECT },
  recordedBy: { select: COMPACT_USER_SELECT },
};

const GRADE_INCLUDE = {
  studentProfile: {
    select: {
      id: true,
      studentCode: true,
      classroomId: true,
      user: { select: COMPACT_USER_SELECT },
    },
  },
  classroom: { select: CLASSROOM_SUMMARY_SELECT },
  subject: { select: SUBJECT_SELECT },
  teacherProfile: {
    select: {
      id: true,
      employeeCode: true,
      user: { select: COMPACT_USER_SELECT },
    },
  },
};

const HOMEWORK_INCLUDE = {
  classroom: { select: CLASSROOM_SUMMARY_SELECT },
  subject: { select: SUBJECT_SELECT },
  teacherProfile: {
    select: {
      id: true,
      employeeCode: true,
      user: { select: COMPACT_USER_SELECT },
    },
  },
  _count: { select: { submissions: true } },
};

function formatGrade(grade) {
  return {
    id: grade.id,
    title: grade.title,
    type: grade.type,
    score: Number(grade.score),
    maxScore: Number(grade.maxScore),
    coefficient: grade.coefficient,
    recordedAt: grade.recordedAt,
    studentProfileId: grade.studentProfileId,
    classroomId: grade.classroomId,
    subjectId: grade.subjectId,
    teacherProfileId: grade.teacherProfileId,
    student: grade.studentProfile,
    classroom: grade.classroom,
    subject: grade.subject,
    teacher: grade.teacherProfile,
    createdAt: grade.createdAt,
    updatedAt: grade.updatedAt,
  };
}

export async function syncStudentGpa(tx, studentProfileId) {
  const grades = await tx.grade.findMany({
    where: { studentProfileId },
    include: { subject: { select: { id: true, name: true, code: true } } },
  });
  const subjectAverages = computeSubjectAverages(grades);
  const overallAverage = computeOverallAverage(subjectAverages);
  await tx.studentProfile.update({
    where: { id: studentProfileId },
    data: { gpa: overallAverage },
  });
  return overallAverage;
}

/* ───────────────────────── F. Attendance Management ───────────────────────── */

export async function listAttendance(query) {
  const { page, pageSize, classroomId, studentProfileId, status, date, from, to } = query;
  const where = {};

  if (classroomId) where.classroomId = classroomId;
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
      include: ATTENDANCE_INCLUDE,
      orderBy: [{ attendanceDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.attendance.count({ where }),
  ]);

  return paginateResult({
    items: rows,
    totalItems,
    page,
    pageSize,
  });
}

export async function getAttendanceStatistics(query = {}) {
  const where = {};
  if (query.classroomId) where.classroomId = query.classroomId;
  if (query.from || query.to) {
    where.attendanceDate = {};
    if (query.from) where.attendanceDate.gte = toUtcDateOnly(query.from);
    if (query.to) where.attendanceDate.lte = toUtcDateOnly(query.to);
  }

  const records = await prisma.attendance.findMany({
    where,
    select: {
      status: true,
      classroomId: true,
      classroom: { select: { id: true, name: true } },
    },
  });

  const overall = computeAttendanceStats(records);

  const byClassroomMap = new Map();
  for (const r of records) {
    if (!byClassroomMap.has(r.classroomId)) {
      byClassroomMap.set(r.classroomId, {
        classroomId: r.classroomId,
        classroomName: r.classroom?.name ?? '',
        records: [],
      });
    }
    byClassroomMap.get(r.classroomId).records.push(r);
  }

  const byClassroom = [...byClassroomMap.values()].map((entry) => ({
    classroomId: entry.classroomId,
    classroomName: entry.classroomName,
    stats: computeAttendanceStats(entry.records),
  }));

  return { overall, byClassroom };
}

export async function recordAttendance(payload, context = {}) {
  const normalizedDate = toUtcDateOnly(payload.attendanceDate);
  const classroomId = payload.classroomId;
  const subjectId = payload.subjectId ?? null;
  const mode = payload.mode ?? 'strict';

  const entries = Array.isArray(payload.records)
    ? payload.records
    : [
        {
          studentProfileId: payload.studentProfileId,
          status: payload.status,
          note: payload.note ?? null,
        },
      ];

  const seenIds = new Set();
  for (const item of entries) {
    if (seenIds.has(item.studentProfileId)) {
      throw conflict('در لیست ارسالی، حضور و غیاب یک دانش‌آموز بیش از یک بار تکرار شده است.');
    }
    seenIds.add(item.studentProfileId);
  }
  const studentIds = [...seenIds];

  const saved = await withTransaction(async (tx) => {
    const classroom = await tx.classroom.findUnique({
      where: { id: classroomId },
      select: { id: true, name: true },
    });
    if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');

    if (subjectId) {
      const subject = await tx.subject.findUnique({
        where: { id: subjectId },
        select: { id: true },
      });
      if (!subject) throw notFound('درس مورد نظر یافت نشد.');
    }

    const students = await tx.studentProfile.findMany({
      where: { id: { in: studentIds } },
      select: { id: true, classroomId: true },
    });
    if (students.length !== studentIds.length) {
      throw notFound('یک یا چند دانش‌آموز در سامانه یافت نشد.');
    }

    const nonMember = students.find((s) => s.classroomId !== classroomId);
    if (nonMember) {
      throw badRequest('همه دانش‌آموزان باید عضو کلاس انتخاب‌شده باشند.');
    }

    const existingRecords = await tx.attendance.findMany({
      where: {
        studentProfileId: { in: studentIds },
        attendanceDate: normalizedDate,
      },
      select: { id: true, studentProfileId: true },
    });

    if (existingRecords.length > 0 && mode !== 'upsert') {
      throw conflict(
        'برای یک یا چند دانش‌آموز در این تاریخ قبلاً حضور و غیاب ثبت شده است (جلوگیری از ثبت تکراری).',
      );
    }

    const results = [];
    for (const entry of entries) {
      const record =
        mode === 'upsert'
          ? await tx.attendance.upsert({
              where: {
                attendance_student_date_unique: {
                  studentProfileId: entry.studentProfileId,
                  attendanceDate: normalizedDate,
                },
              },
              update: {
                classroomId,
                subjectId,
                status: entry.status,
                note: entry.note ?? null,
                recordedById: context.actorId ?? null,
              },
              create: {
                studentProfileId: entry.studentProfileId,
                classroomId,
                subjectId,
                attendanceDate: normalizedDate,
                status: entry.status,
                note: entry.note ?? null,
                recordedById: context.actorId ?? null,
              },
              include: ATTENDANCE_INCLUDE,
            })
          : await tx.attendance.create({
              data: {
                studentProfileId: entry.studentProfileId,
                classroomId,
                subjectId,
                attendanceDate: normalizedDate,
                status: entry.status,
                note: entry.note ?? null,
                recordedById: context.actorId ?? null,
              },
              include: ATTENDANCE_INCLUDE,
            });
      results.push(record);
    }

    return results;
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_CREATED',
    entityType: 'Attendance',
    entityId: classroomId,
    metadata: {
      attendanceDate: normalizedDate.toISOString().slice(0, 10),
      count: saved.length,
      mode,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return Array.isArray(payload.records) ? { count: saved.length, records: saved } : saved[0];
}

export async function updateAttendance(id, data, context = {}) {
  const existing = await prisma.attendance.findUnique({
    where: { id },
    select: { id: true, classroomId: true, subjectId: true, recordedById: true },
  });
  if (!existing) throw notFound('رکورد حضور و غیاب یافت نشد.');

  if (data.subjectId) {
    const subject = await prisma.subject.findUnique({
      where: { id: data.subjectId },
      select: { id: true },
    });
    if (!subject) throw notFound('درس مورد نظر یافت نشد.');
  }

  const record = await prisma.attendance.update({
    where: { id },
    data: {
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.note !== undefined ? { note: data.note } : {}),
      ...(data.subjectId !== undefined ? { subjectId: data.subjectId } : {}),
    },
    include: ATTENDANCE_INCLUDE,
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Attendance',
    entityId: id,
    metadata: { fields: Object.keys(data) },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return record;
}

/* ───────────────────────── G. Grades Management ───────────────────────── */

export async function listGrades(query) {
  const { page, pageSize, classroomId, subjectId, studentProfileId, teacherProfileId, type } =
    query;
  const where = {};

  if (classroomId) where.classroomId = classroomId;
  if (subjectId) where.subjectId = subjectId;
  if (studentProfileId) where.studentProfileId = studentProfileId;
  if (teacherProfileId) where.teacherProfileId = teacherProfileId;
  if (type) where.type = type;

  const { skip, take } = toSkipTake({ page, pageSize });
  const [rows, totalItems] = await Promise.all([
    prisma.grade.findMany({
      where,
      include: GRADE_INCLUDE,
      orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.grade.count({ where }),
  ]);

  return paginateResult({
    items: rows.map(formatGrade),
    totalItems,
    page,
    pageSize,
  });
}

export async function getGradesSummary(query = {}) {
  const where = {};
  if (query.classroomId) where.classroomId = query.classroomId;
  if (query.subjectId) where.subjectId = query.subjectId;
  if (query.studentProfileId) where.studentProfileId = query.studentProfileId;

  const grades = await prisma.grade.findMany({
    where,
    include: {
      subject: { select: SUBJECT_SELECT },
      studentProfile: {
        select: {
          id: true,
          studentCode: true,
          user: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });

  const subjectAverages = computeSubjectAverages(grades);
  const overallAverage = computeOverallAverage(subjectAverages);

  const byStudentMap = new Map();
  for (const g of grades) {
    if (!byStudentMap.has(g.studentProfileId)) {
      byStudentMap.set(g.studentProfileId, {
        studentProfileId: g.studentProfileId,
        studentCode: g.studentProfile?.studentCode ?? '',
        fullName: g.studentProfile?.user
          ? `${g.studentProfile.user.firstName} ${g.studentProfile.user.lastName}`
          : '',
        grades: [],
      });
    }
    byStudentMap.get(g.studentProfileId).grades.push(g);
  }

  const studentSummaries = [...byStudentMap.values()]
    .map((entry) => {
      const subAvg = computeSubjectAverages(entry.grades);
      const avg = computeOverallAverage(subAvg);
      return {
        studentProfileId: entry.studentProfileId,
        studentCode: entry.studentCode,
        fullName: entry.fullName,
        gradeCount: entry.grades.length,
        average: avg,
      };
    })
    .sort((a, b) => (b.average ?? 0) - (a.average ?? 0));

  return {
    totalGrades: grades.length,
    overallAverage,
    subjectAverages,
    studentSummaries,
  };
}

export async function createGrade(data, context = {}) {
  if (data.score > data.maxScore) {
    throw badRequest('نمره کسب‌شده نمی‌تواند بزرگ‌تر از سقف نمره باشد.');
  }

  const created = await withTransaction(async (tx) => {
    const [student, classroom, subject, teacher] = await Promise.all([
      tx.studentProfile.findUnique({
        where: { id: data.studentProfileId },
        select: { id: true, classroomId: true },
      }),
      tx.classroom.findUnique({ where: { id: data.classroomId }, select: { id: true } }),
      tx.subject.findUnique({ where: { id: data.subjectId }, select: { id: true } }),
      tx.teacherProfile.findUnique({
        where: { id: data.teacherProfileId },
        select: { id: true, status: true },
      }),
    ]);

    if (!student) throw notFound('دانش‌آموز مورد نظر یافت نشد.');
    if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');
    if (!subject) throw notFound('درس مورد نظر یافت نشد.');
    if (!teacher) throw notFound('معلم مورد نظر یافت نشد.');

    if (student.classroomId !== data.classroomId) {
      throw badRequest('دانش‌آموز انتخاب‌شده عضو این کلاس نیست.');
    }

    const grade = await tx.grade.create({
      data: {
        studentProfileId: data.studentProfileId,
        classroomId: data.classroomId,
        subjectId: data.subjectId,
        teacherProfileId: data.teacherProfileId,
        title: data.title,
        type: data.type ?? 'QUIZ',
        score: round2(data.score),
        maxScore: round2(data.maxScore ?? 20),
        coefficient: data.coefficient ?? 1,
        ...(data.recordedAt ? { recordedAt: toUtcDateOnly(data.recordedAt) } : {}),
      },
      include: GRADE_INCLUDE,
    });

    await syncStudentGpa(tx, data.studentProfileId);
    return grade;
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_CREATED',
    entityType: 'Grade',
    entityId: created.id,
    metadata: {
      studentProfileId: created.studentProfileId,
      classroomId: created.classroomId,
      subjectId: created.subjectId,
      score: Number(created.score),
      maxScore: Number(created.maxScore),
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatGrade(created);
}

export async function updateGrade(id, data, context = {}) {
  const existing = await prisma.grade.findUnique({
    where: { id },
  });
  if (!existing) throw notFound('نمره مورد نظر یافت نشد.');

  const nextScore = data.score !== undefined ? data.score : Number(existing.score);
  const nextMaxScore = data.maxScore !== undefined ? data.maxScore : Number(existing.maxScore);
  if (nextScore > nextMaxScore) {
    throw badRequest('نمره کسب‌شده نمی‌تواند بزرگ‌تر از سقف نمره (maxScore) باشد.');
  }

  const updated = await withTransaction(async (tx) => {
    const grade = await tx.grade.update({
      where: { id },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.score !== undefined ? { score: round2(data.score) } : {}),
        ...(data.maxScore !== undefined ? { maxScore: round2(data.maxScore) } : {}),
        ...(data.coefficient !== undefined ? { coefficient: data.coefficient } : {}),
        ...(data.recordedAt !== undefined
          ? { recordedAt: toUtcDateOnly(data.recordedAt) }
          : {}),
      },
      include: GRADE_INCLUDE,
    });

    await syncStudentGpa(tx, existing.studentProfileId);
    return grade;
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Grade',
    entityId: id,
    metadata: {
      previousScore: Number(existing.score),
      newScore: Number(updated.score),
      fields: Object.keys(data),
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatGrade(updated);
}

export async function deleteGrade(id, context = {}) {
  const existing = await prisma.grade.findUnique({
    where: { id },
    select: { id: true, studentProfileId: true, score: true, subjectId: true },
  });
  if (!existing) throw notFound('نمره مورد نظر یافت نشد.');

  await withTransaction(async (tx) => {
    await tx.grade.delete({ where: { id } });
    await syncStudentGpa(tx, existing.studentProfileId);
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_DELETED',
    entityType: 'Grade',
    entityId: id,
    metadata: {
      studentProfileId: existing.studentProfileId,
      previousScore: Number(existing.score),
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}

/* ───────────────────────── H. Homework Management ───────────────────────── */

function formatHomeworkAdmin(hw) {
  return {
    id: hw.id,
    title: hw.title,
    description: hw.description,
    classroomId: hw.classroomId,
    subjectId: hw.subjectId,
    teacherProfileId: hw.teacherProfileId,
    assignedAt: hw.assignedAt,
    dueDate: hw.dueDate,
    maxScore: Number(hw.maxScore),
    classroom: hw.classroom,
    subject: hw.subject,
    teacher: hw.teacherProfile,
    submissionCount: hw._count?.submissions ?? hw.submissions?.length ?? 0,
    ...(hw.submissions
      ? {
          submissions: hw.submissions.map((s) => ({
            id: s.id,
            studentProfileId: s.studentProfileId,
            status: s.status,
            submittedAt: s.submittedAt,
            score: s.score !== null ? Number(s.score) : null,
            feedback: s.feedback,
            student: s.studentProfile,
          })),
        }
      : {}),
    createdAt: hw.createdAt,
    updatedAt: hw.updatedAt,
  };
}

export async function listHomework(query) {
  const { page, pageSize, classroomId, subjectId, teacherProfileId } = query;
  const where = {};

  if (classroomId) where.classroomId = classroomId;
  if (subjectId) where.subjectId = subjectId;
  if (teacherProfileId) where.teacherProfileId = teacherProfileId;

  const { skip, take } = toSkipTake({ page, pageSize });
  const [rows, totalItems] = await Promise.all([
    prisma.homework.findMany({
      where,
      include: HOMEWORK_INCLUDE,
      orderBy: [{ dueDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.homework.count({ where }),
  ]);

  return paginateResult({
    items: rows.map(formatHomeworkAdmin),
    totalItems,
    page,
    pageSize,
  });
}

export async function getHomeworkById(id) {
  const hw = await prisma.homework.findUnique({
    where: { id },
    include: {
      ...HOMEWORK_INCLUDE,
      submissions: {
        include: {
          studentProfile: {
            select: {
              id: true,
              studentCode: true,
              user: { select: COMPACT_USER_SELECT },
            },
          },
        },
        orderBy: [{ updatedAt: 'desc' }],
      },
    },
  });
  if (!hw) throw notFound('تکلیف مورد نظر یافت نشد.');
  return formatHomeworkAdmin(hw);
}

export async function createHomework(data, context = {}) {
  const assignedAt = toUtcDateOnly(data.assignedAt ?? new Date());
  const dueDate = toUtcDateOnly(data.dueDate);

  if (dueDate.getTime() < assignedAt.getTime()) {
    throw badRequest('مهلت تحویل (dueDate) نمی‌تواند قبل از تاریخ ثبت تکلیف باشد.');
  }

  const created = await withTransaction(async (tx) => {
    const [classroom, subject, teacher] = await Promise.all([
      tx.classroom.findUnique({ where: { id: data.classroomId }, select: { id: true } }),
      tx.subject.findUnique({ where: { id: data.subjectId }, select: { id: true } }),
      tx.teacherProfile.findUnique({ where: { id: data.teacherProfileId }, select: { id: true } }),
    ]);

    if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');
    if (!subject) throw notFound('درس مورد نظر یافت نشد.');
    if (!teacher) throw notFound('معلم مورد نظر یافت نشد.');

    const hw = await tx.homework.create({
      data: {
        title: data.title,
        description: data.description,
        classroomId: data.classroomId,
        subjectId: data.subjectId,
        teacherProfileId: data.teacherProfileId,
        assignedAt,
        dueDate,
        maxScore: round2(data.maxScore ?? 20),
      },
      include: HOMEWORK_INCLUDE,
    });

    const activeStudents = await tx.studentProfile.findMany({
      where: { classroomId: data.classroomId, enrollmentStatus: 'ACTIVE' },
      select: { id: true },
    });

    if (activeStudents.length > 0) {
      await tx.homeworkSubmission.createMany({
        data: activeStudents.map((s) => ({
          homeworkId: hw.id,
          studentProfileId: s.id,
          status: 'PENDING',
        })),
        skipDuplicates: true,
      });
    }

    return tx.homework.findUnique({ where: { id: hw.id }, include: HOMEWORK_INCLUDE });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_CREATED',
    entityType: 'Homework',
    entityId: created.id,
    metadata: {
      classroomId: created.classroomId,
      subjectId: created.subjectId,
      dueDate: dueDate.toISOString().slice(0, 10),
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatHomeworkAdmin(created);
}

export async function updateHomework(id, data, context = {}) {
  const existing = await prisma.homework.findUnique({ where: { id } });
  if (!existing) throw notFound('تکلیف مورد نظر یافت نشد.');

  const nextDueDate = data.dueDate ? toUtcDateOnly(data.dueDate) : existing.dueDate;
  if (nextDueDate.getTime() < existing.assignedAt.getTime()) {
    throw badRequest('مهلت تحویل نمی‌تواند قبل از تاریخ ثبت تکلیف باشد.');
  }

  if (data.classroomId) {
    const classroom = await prisma.classroom.findUnique({
      where: { id: data.classroomId },
      select: { id: true },
    });
    if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');
  }

  if (data.maxScore !== undefined) {
    const maxGraded = await prisma.homeworkSubmission.aggregate({
      where: { homeworkId: id, score: { not: null } },
      _max: { score: true },
    });
    if (maxGraded._max.score !== null && Number(maxGraded._max.score) > data.maxScore) {
      throw conflict(
        'سقف نمره جدید کمتر از نمره ثبت‌شده برای برخی تحویل‌های دانش‌آموزان است.',
      );
    }
  }

  const updated = await prisma.homework.update({
    where: { id },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.classroomId !== undefined ? { classroomId: data.classroomId } : {}),
      ...(data.dueDate !== undefined ? { dueDate: nextDueDate } : {}),
      ...(data.maxScore !== undefined ? { maxScore: round2(data.maxScore) } : {}),
    },
    include: HOMEWORK_INCLUDE,
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Homework',
    entityId: id,
    metadata: { fields: Object.keys(data) },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatHomeworkAdmin(updated);
}

export async function deleteHomeworkSafely(id, { force = false } = {}, context = {}) {
  const existing = await prisma.homework.findUnique({
    where: { id },
    include: {
      submissions: {
        where: { status: { in: ['SUBMITTED', 'LATE', 'GRADED'] } },
        select: { id: true },
      },
    },
  });
  if (!existing) throw notFound('تکلیف مورد نظر یافت نشد.');

  if (existing.submissions.length > 0 && !force) {
    throw conflict(
      'برای این تکلیف پاسخ یا نمره ثبت شده است؛ حذف بدون تایید صریح مجاز نیست.',
    );
  }

  await prisma.homework.delete({ where: { id } });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_DELETED',
    entityType: 'Homework',
    entityId: id,
    metadata: { force },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}

export async function listHomeworkSubmissions(homeworkId) {
  const hw = await prisma.homework.findUnique({
    where: { id: homeworkId },
    select: { id: true, title: true, maxScore: true, dueDate: true, classroomId: true },
  });
  if (!hw) throw notFound('تکلیف مورد نظر یافت نشد.');

  const submissions = await prisma.homeworkSubmission.findMany({
    where: { homeworkId },
    include: {
      studentProfile: {
        select: {
          id: true,
          studentCode: true,
          user: { select: COMPACT_USER_SELECT },
        },
      },
    },
    orderBy: [{ updatedAt: 'desc' }],
  });

  return {
    homework: { ...hw, maxScore: Number(hw.maxScore) },
    submissions: submissions.map((s) => ({
      id: s.id,
      homeworkId: s.homeworkId,
      studentProfileId: s.studentProfileId,
      status: s.status,
      submittedAt: s.submittedAt,
      score: s.score !== null ? Number(s.score) : null,
      feedback: s.feedback,
      student: s.studentProfile,
      updatedAt: s.updatedAt,
    })),
  };
}

export async function gradeOrUpdateSubmission(homeworkId, submissionId, data, context = {}) {
  const submission = await prisma.homeworkSubmission.findUnique({
    where: { id: submissionId },
    include: {
      homework: {
        select: {
          id: true,
          maxScore: true,
          teacherProfileId: true,
          classroomId: true,
          subjectId: true,
        },
      },
    },
  });
  if (!submission || submission.homeworkId !== homeworkId) {
    throw notFound('تحویل تکلیف مورد نظر یافت نشد.');
  }

  if (data.score !== undefined && data.score !== null) {
    if (data.score > Number(submission.homework.maxScore)) {
      throw badRequest(
        `نمره تکلیف نمی‌تواند بیشتر از سقف نمره تکلیف (${Number(submission.homework.maxScore)}) باشد.`,
      );
    }
  }

  const nextStatus =
    data.status ?? (data.score !== undefined && data.score !== null ? 'GRADED' : submission.status);

  const updated = await prisma.homeworkSubmission.update({
    where: { id: submissionId },
    data: {
      status: nextStatus,
      ...(data.score !== undefined
        ? { score: data.score === null ? null : round2(data.score) }
        : {}),
      ...(data.feedback !== undefined ? { feedback: data.feedback } : {}),
    },
    include: {
      studentProfile: {
        select: {
          id: true,
          studentCode: true,
          user: { select: COMPACT_USER_SELECT },
        },
      },
    },
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'HomeworkSubmission',
    entityId: submissionId,
    metadata: {
      homeworkId,
      status: updated.status,
      score: updated.score !== null ? Number(updated.score) : null,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return {
    id: updated.id,
    homeworkId: updated.homeworkId,
    studentProfileId: updated.studentProfileId,
    status: updated.status,
    submittedAt: updated.submittedAt,
    score: updated.score !== null ? Number(updated.score) : null,
    feedback: updated.feedback,
    student: updated.studentProfile,
    updatedAt: updated.updatedAt,
  };
}
