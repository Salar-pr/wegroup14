/**
 * Admin — D. Class Management & E. Subject Management Services.
 */
import { prisma, withTransaction } from '../../../config/database.js';
import { badRequest, conflict, notFound } from '../../../errors/AppError.js';
import {
  CLASSROOM_SUMMARY_SELECT,
  COMPACT_USER_SELECT,
  paginateResult,
  recordAdminAudit,
  SUBJECT_SELECT,
  toSkipTake,
} from '../repositories/projections.js';

const CLASSROOM_DETAIL_INCLUDE = {
  homeroomTeacher: {
    select: {
      id: true,
      employeeCode: true,
      specialty: true,
      status: true,
      user: { select: COMPACT_USER_SELECT },
    },
  },
  students: {
    where: { user: { deletedAt: null } },
    include: { user: { select: COMPACT_USER_SELECT } },
    orderBy: [{ studentCode: 'asc' }],
  },
  assignments: {
    include: {
      teacherProfile: {
        select: {
          id: true,
          employeeCode: true,
          specialty: true,
          status: true,
          user: { select: COMPACT_USER_SELECT },
        },
      },
      subject: { select: SUBJECT_SELECT },
    },
  },
  schedules: {
    include: {
      subject: { select: SUBJECT_SELECT },
      teacherProfile: {
        select: {
          id: true,
          employeeCode: true,
          user: { select: COMPACT_USER_SELECT },
        },
      },
    },
    orderBy: [{ dayOfWeek: 'asc' }, { period: 'asc' }],
  },
};

function formatClassroom(cls) {
  const activeStudents = (cls.students ?? []).filter((s) => s.enrollmentStatus === 'ACTIVE');
  const enrolledCount = cls._count?.students ?? activeStudents.length;
  return {
    id: cls.id,
    name: cls.name,
    academicYear: cls.academicYear,
    gradeLevel: cls.gradeLevel,
    fieldOfStudy: cls.fieldOfStudy,
    capacity: cls.capacity,
    enrolledCount,
    availableSeats: Math.max(0, cls.capacity - enrolledCount),
    room: cls.room,
    homeroomTeacherId: cls.homeroomTeacherId,
    homeroomTeacher: cls.homeroomTeacher ?? null,
    ...(cls.students
      ? {
          students: cls.students.map((s) => ({
            id: s.id,
            studentCode: s.studentCode,
            gradeLevel: s.gradeLevel,
            enrollmentStatus: s.enrollmentStatus,
            user: s.user,
          })),
        }
      : {}),
    ...(cls.assignments
      ? {
          teacherAssignments: cls.assignments.map((tc) => ({
            id: tc.id,
            teacher: tc.teacherProfile,
            subject: tc.subject,
          })),
        }
      : {}),
    ...(cls.schedules ? { schedules: cls.schedules } : {}),
    createdAt: cls.createdAt,
    updatedAt: cls.updatedAt,
  };
}

async function validateActiveTeacher(tx, teacherProfileId) {
  const teacher = await tx.teacherProfile.findUnique({
    where: { id: teacherProfileId },
    include: { user: { select: { isActive: true, deletedAt: true } } },
  });
  if (!teacher || teacher.user.deletedAt) {
    throw notFound('معلم انتخاب‌شده یافت نشد.');
  }
  if (teacher.status === 'INACTIVE' || !teacher.user.isActive) {
    throw conflict('انتساب کلاس به معلم غیرفعال مجاز نیست.');
  }
  return teacher;
}

/* ───────────────────────── D. Class Management ───────────────────────── */

export async function listClasses(query) {
  const { page, pageSize, search, gradeLevel, academicYear } = query;
  const where = {};

  if (gradeLevel) where.gradeLevel = gradeLevel;
  if (academicYear) where.academicYear = academicYear;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { room: { contains: search, mode: 'insensitive' } },
      { fieldOfStudy: { contains: search, mode: 'insensitive' } },
    ];
  }

  const { skip, take } = toSkipTake({ page, pageSize });
  const [rows, totalItems] = await Promise.all([
    prisma.classroom.findMany({
      where,
      include: {
        homeroomTeacher: {
          select: {
            id: true,
            employeeCode: true,
            user: { select: COMPACT_USER_SELECT },
          },
        },
        _count: {
          select: {
            students: { where: { enrollmentStatus: 'ACTIVE' } },
          },
        },
      },
      orderBy: [{ academicYear: 'desc' }, { name: 'asc' }],
      skip,
      take,
    }),
    prisma.classroom.count({ where }),
  ]);

  return paginateResult({
    items: rows.map(formatClassroom),
    totalItems,
    page,
    pageSize,
  });
}

export async function getClassById(id) {
  const cls = await prisma.classroom.findUnique({
    where: { id },
    include: CLASSROOM_DETAIL_INCLUDE,
  });
  if (!cls) throw notFound('کلاس مورد نظر یافت نشد.');
  return formatClassroom(cls);
}

export async function createClass(data, context = {}) {
  const duplicate = await prisma.classroom.findUnique({
    where: {
      classroom_name_year_unique: {
        name: data.name,
        academicYear: data.academicYear,
      },
    },
    select: { id: true },
  });
  if (duplicate) {
    throw conflict('کلاسی با همین نام در این سال تحصیلی قبلاً ایجاد شده است.');
  }

  const created = await withTransaction(async (tx) => {
    if (data.homeroomTeacherId) {
      await validateActiveTeacher(tx, data.homeroomTeacherId);
    }

    return tx.classroom.create({
      data: {
        name: data.name,
        academicYear: data.academicYear,
        gradeLevel: data.gradeLevel,
        fieldOfStudy: data.fieldOfStudy ?? null,
        capacity: data.capacity,
        homeroomTeacherId: data.homeroomTeacherId ?? null,
        room: data.room ?? null,
      },
      include: CLASSROOM_DETAIL_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_CREATED',
    entityType: 'Classroom',
    entityId: created.id,
    metadata: { name: created.name, academicYear: created.academicYear, capacity: created.capacity },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatClassroom(created);
}

export async function updateClass(id, data, context = {}) {
  const existing = await prisma.classroom.findUnique({
    where: { id },
    select: { id: true, name: true, academicYear: true, capacity: true },
  });
  if (!existing) throw notFound('کلاس مورد نظر یافت نشد.');

  const updated = await withTransaction(async (tx) => {
    if (data.homeroomTeacherId) {
      await validateActiveTeacher(tx, data.homeroomTeacherId);
    }

    if (data.capacity !== undefined) {
      const activeCount = await tx.studentProfile.count({
        where: { classroomId: id, enrollmentStatus: 'ACTIVE' },
      });
      if (data.capacity < activeCount) {
        throw conflict(
          `ظرفیت جدید (${data.capacity}) نمی‌تواند کمتر از تعداد دانش‌آموزان فعال فعلی کلاس (${activeCount}) باشد.`,
        );
      }
    }

    const nextName = data.name ?? existing.name;
    const nextYear = data.academicYear ?? existing.academicYear;
    if (nextName !== existing.name || nextYear !== existing.academicYear) {
      const duplicate = await tx.classroom.findUnique({
        where: {
          classroom_name_year_unique: {
            name: nextName,
            academicYear: nextYear,
          },
        },
        select: { id: true },
      });
      if (duplicate && duplicate.id !== id) {
        throw conflict('کلاسی با همین نام در این سال تحصیلی وجود دارد.');
      }
    }

    return tx.classroom.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.academicYear !== undefined ? { academicYear: data.academicYear } : {}),
        ...(data.gradeLevel !== undefined ? { gradeLevel: data.gradeLevel } : {}),
        ...(data.fieldOfStudy !== undefined ? { fieldOfStudy: data.fieldOfStudy } : {}),
        ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
        ...(data.homeroomTeacherId !== undefined
          ? { homeroomTeacherId: data.homeroomTeacherId }
          : {}),
        ...(data.room !== undefined ? { room: data.room } : {}),
      },
      include: CLASSROOM_DETAIL_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Classroom',
    entityId: id,
    metadata: { fields: Object.keys(data) },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatClassroom(updated);
}

export async function assignStudentsToClass(classroomId, { studentProfileIds }, context = {}) {
  const uniqueIds = [...new Set(studentProfileIds)];

  const updated = await withTransaction(async (tx) => {
    const classroom = await tx.classroom.findUnique({
      where: { id: classroomId },
      select: { id: true, name: true, capacity: true },
    });
    if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');

    const students = await tx.studentProfile.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, classroomId: true, enrollmentStatus: true },
    });
    if (students.length !== uniqueIds.length) {
      throw notFound('یک یا چند دانش‌آموز انتخابی یافت نشد.');
    }

    const currentActiveInClass = await tx.studentProfile.count({
      where: { classroomId, enrollmentStatus: 'ACTIVE' },
    });

    const newlyAddedActiveCount = students.filter(
      (s) => s.classroomId !== classroomId && s.enrollmentStatus === 'ACTIVE',
    ).length;

    if (currentActiveInClass + newlyAddedActiveCount > classroom.capacity) {
      throw conflict(
        `ظرفیت کلاس «${classroom.name}» کافی نیست (ظرفیت: ${classroom.capacity}، پس از افزودن: ${
          currentActiveInClass + newlyAddedActiveCount
        }).`,
      );
    }

    await tx.studentProfile.updateMany({
      where: { id: { in: uniqueIds } },
      data: { classroomId },
    });

    return tx.classroom.findUnique({
      where: { id: classroomId },
      include: CLASSROOM_DETAIL_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Classroom',
    entityId: classroomId,
    metadata: { assignedStudentCount: uniqueIds.length },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatClassroom(updated);
}

export async function assignTeacherToClass(
  classroomId,
  { teacherProfileId, subjectId },
  context = {},
) {
  const created = await withTransaction(async (tx) => {
    const [classroom, subject] = await Promise.all([
      tx.classroom.findUnique({ where: { id: classroomId }, select: { id: true } }),
      tx.subject.findUnique({ where: { id: subjectId }, select: { id: true } }),
    ]);
    if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');
    if (!subject) throw notFound('درس مورد نظر یافت نشد.');

    await validateActiveTeacher(tx, teacherProfileId);

    const existing = await tx.teacherClass.findUnique({
      where: {
        teacher_class_subject_unique: {
          teacherProfileId,
          classroomId,
          subjectId,
        },
      },
    });
    if (existing) {
      throw conflict('این انتساب معلم و درس برای این کلاس قبلاً ثبت شده است.');
    }

    return tx.teacherClass.create({
      data: { teacherProfileId, classroomId, subjectId },
      include: {
        classroom: { select: CLASSROOM_SUMMARY_SELECT },
        subject: { select: SUBJECT_SELECT },
        teacherProfile: {
          select: { id: true, employeeCode: true, user: { select: COMPACT_USER_SELECT } },
        },
      },
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_CREATED',
    entityType: 'TeacherClass',
    entityId: created.id,
    metadata: { classroomId, teacherProfileId, subjectId },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return created;
}

export async function upsertClassScheduleSlot(classroomId, data, context = {}) {
  if (data.startsAt && data.endsAt && data.startsAt >= data.endsAt) {
    throw badRequest('ساعت پایان زنگ باید بعد از ساعت شروع باشد.');
  }

  const slot = await withTransaction(async (tx) => {
    const [classroom, subject] = await Promise.all([
      tx.classroom.findUnique({ where: { id: classroomId }, select: { id: true, room: true } }),
      tx.subject.findUnique({ where: { id: data.subjectId }, select: { id: true } }),
    ]);
    if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');
    if (!subject) throw notFound('درس مورد نظر یافت نشد.');

    await validateActiveTeacher(tx, data.teacherProfileId);

    const teacherClash = await tx.schedule.findFirst({
      where: {
        teacherProfileId: data.teacherProfileId,
        dayOfWeek: data.dayOfWeek,
        period: data.period,
        classroomId: { not: classroomId },
      },
      include: { classroom: { select: { name: true } } },
    });
    if (teacherClash) {
      throw conflict(
        `تداخل برنامه هفتگی: این معلم در همین روز و زنگ در کلاس «${teacherClash.classroom.name}» برنامه دارد.`,
      );
    }

    await tx.teacherClass.upsert({
      where: {
        teacher_class_subject_unique: {
          teacherProfileId: data.teacherProfileId,
          classroomId,
          subjectId: data.subjectId,
        },
      },
      update: {},
      create: {
        teacherProfileId: data.teacherProfileId,
        classroomId,
        subjectId: data.subjectId,
      },
    });

    return tx.schedule.upsert({
      where: {
        schedule_slot_unique: {
          classroomId,
          dayOfWeek: data.dayOfWeek,
          period: data.period,
        },
      },
      update: {
        subjectId: data.subjectId,
        teacherProfileId: data.teacherProfileId,
        startsAt: data.startsAt ?? null,
        endsAt: data.endsAt ?? null,
        room: data.room ?? classroom.room ?? null,
      },
      create: {
        classroomId,
        subjectId: data.subjectId,
        teacherProfileId: data.teacherProfileId,
        dayOfWeek: data.dayOfWeek,
        period: data.period,
        startsAt: data.startsAt ?? null,
        endsAt: data.endsAt ?? null,
        room: data.room ?? classroom.room ?? null,
      },
      include: {
        classroom: { select: CLASSROOM_SUMMARY_SELECT },
        subject: { select: SUBJECT_SELECT },
        teacherProfile: {
          select: { id: true, employeeCode: true, user: { select: COMPACT_USER_SELECT } },
        },
      },
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Schedule',
    entityId: slot.id,
    metadata: { classroomId, dayOfWeek: data.dayOfWeek, period: data.period },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return slot;
}

export async function deleteScheduleSlot(scheduleId, context = {}) {
  const existing = await prisma.schedule.findUnique({ where: { id: scheduleId } });
  if (!existing) throw notFound('ردیف برنامه هفتگی یافت نشد.');

  await prisma.schedule.delete({ where: { id: scheduleId } });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_DELETED',
    entityType: 'Schedule',
    entityId: scheduleId,
    metadata: { classroomId: existing.classroomId },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}

/* ───────────────────────── E. Subject Management ───────────────────────── */

export async function listSubjects(query) {
  const { page, pageSize, search } = query;
  const where = {};

  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { code: { contains: search, mode: 'insensitive' } },
    ];
  }

  const { skip, take } = toSkipTake({ page, pageSize });
  const [rows, totalItems] = await Promise.all([
    prisma.subject.findMany({
      where,
      include: {
        assignments: {
          include: {
            classroom: { select: CLASSROOM_SUMMARY_SELECT },
            teacherProfile: {
              select: { id: true, employeeCode: true, user: { select: COMPACT_USER_SELECT } },
            },
          },
        },
      },
      orderBy: [{ code: 'asc' }],
      skip,
      take,
    }),
    prisma.subject.count({ where }),
  ]);

  return paginateResult({
    items: rows.map((sub) => ({
      id: sub.id,
      name: sub.name,
      code: sub.code,
      weeklyHours: sub.weeklyHours,
      assignments: sub.assignments.map((tc) => ({
        id: tc.id,
        classroom: tc.classroom,
        teacher: tc.teacherProfile,
      })),
      createdAt: sub.createdAt,
      updatedAt: sub.updatedAt,
    })),
    totalItems,
    page,
    pageSize,
  });
}

export async function getSubjectById(id) {
  const sub = await prisma.subject.findUnique({
    where: { id },
    include: {
      assignments: {
        include: {
          classroom: { select: CLASSROOM_SUMMARY_SELECT },
          teacherProfile: {
            select: { id: true, employeeCode: true, user: { select: COMPACT_USER_SELECT } },
          },
        },
      },
    },
  });
  if (!sub) throw notFound('درس مورد نظر یافت نشد.');
  return {
    id: sub.id,
    name: sub.name,
    code: sub.code,
    weeklyHours: sub.weeklyHours,
    assignments: sub.assignments.map((tc) => ({
      id: tc.id,
      classroom: tc.classroom,
      teacher: tc.teacherProfile,
    })),
    createdAt: sub.createdAt,
    updatedAt: sub.updatedAt,
  };
}

export async function createSubject(data, context = {}) {
  const existing = await prisma.subject.findFirst({
    where: { OR: [{ code: data.code }, { name: data.name }] },
    select: { id: true },
  });
  if (existing) {
    throw conflict('درسی با همین نام یا کد قبلاً ثبت شده است.');
  }

  const created = await prisma.subject.create({
    data: {
      name: data.name,
      code: data.code,
      weeklyHours: data.weeklyHours,
    },
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_CREATED',
    entityType: 'Subject',
    entityId: created.id,
    metadata: { name: created.name, code: created.code },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return created;
}

export async function updateSubject(id, data, context = {}) {
  const existing = await prisma.subject.findUnique({ where: { id } });
  if (!existing) throw notFound('درس مورد نظر یافت نشد.');

  if (data.code || data.name) {
    const orClauses = [];
    if (data.code) orClauses.push({ code: data.code });
    if (data.name) orClauses.push({ name: data.name });

    const duplicate = await prisma.subject.findFirst({
      where: {
        id: { not: id },
        OR: orClauses,
      },
      select: { id: true },
    });
    if (duplicate) {
      throw conflict('درسی با همین نام یا کد وجود دارد.');
    }
  }

  const updated = await prisma.subject.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.code !== undefined ? { code: data.code } : {}),
      ...(data.weeklyHours !== undefined ? { weeklyHours: data.weeklyHours } : {}),
    },
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Subject',
    entityId: id,
    metadata: { fields: Object.keys(data) },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return updated;
}

export async function assignSubjectToTeacherAndClass(
  subjectId,
  { teacherProfileId, classroomId },
  context = {},
) {
  return assignTeacherToClass(classroomId, { teacherProfileId, subjectId }, context);
}
