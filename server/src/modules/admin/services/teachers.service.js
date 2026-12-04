/**
 * Admin — C. Teacher Management Service.
 */
import { prisma, withTransaction } from '../../../config/database.js';
import { ROLES } from '../../../constants/roles.js';
import { conflict, notFound } from '../../../errors/AppError.js';
import { hashPassword, truncateForBcrypt } from '../../../utils/password.js';
import {
  CLASSROOM_SUMMARY_SELECT,
  paginateResult,
  recordAdminAudit,
  SAFE_USER_SELECT,
  SUBJECT_SELECT,
  toSkipTake,
} from '../repositories/projections.js';

const TEACHER_INCLUDE = {
  user: { select: { ...SAFE_USER_SELECT, deletedAt: true } },
  homeroomClasses: { select: CLASSROOM_SUMMARY_SELECT },
  assignments: {
    include: {
      classroom: { select: CLASSROOM_SUMMARY_SELECT },
      subject: { select: SUBJECT_SELECT },
    },
  },
};

function formatTeacher(profile) {
  const safeUser = { ...profile.user };
  delete safeUser.deletedAt;
  delete safeUser.passwordHash;

  const uniqueSubjectMap = new Map();
  const uniqueClassroomMap = new Map();

  for (const hc of profile.homeroomClasses ?? []) {
    uniqueClassroomMap.set(hc.id, hc);
  }
  for (const tc of profile.assignments ?? []) {
    if (tc.subject) uniqueSubjectMap.set(tc.subject.id, tc.subject);
    if (tc.classroom) uniqueClassroomMap.set(tc.classroom.id, tc.classroom);
  }

  return {
    id: profile.id,
    userId: profile.userId,
    employeeCode: profile.employeeCode,
    specialty: profile.specialty,
    status: profile.status,
    hiredAt: profile.hiredAt,
    user: safeUser,
    homeroomClassrooms: profile.homeroomClasses ?? [],
    assignments: (profile.assignments ?? []).map((tc) => ({
      id: tc.id,
      classroom: tc.classroom,
      subject: tc.subject,
    })),
    subjects: [...uniqueSubjectMap.values()],
    classrooms: [...uniqueClassroomMap.values()],
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

export async function listTeachers(query) {
  const { page, pageSize, search, status, subjectId, classroomId } = query;
  const where = {
    user: { deletedAt: null },
  };

  if (status) where.status = status;
  if (subjectId || classroomId) {
    where.assignments = {
      some: {
        ...(subjectId ? { subjectId } : {}),
        ...(classroomId ? { classroomId } : {}),
      },
    };
  }
  if (search) {
    where.OR = [
      { employeeCode: { contains: search, mode: 'insensitive' } },
      { specialty: { contains: search, mode: 'insensitive' } },
      { user: { firstName: { contains: search, mode: 'insensitive' } } },
      { user: { lastName: { contains: search, mode: 'insensitive' } } },
      { user: { nationalId: { contains: search } } },
    ];
  }

  const { skip, take } = toSkipTake({ page, pageSize });
  const [rows, totalItems] = await Promise.all([
    prisma.teacherProfile.findMany({
      where,
      include: TEACHER_INCLUDE,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.teacherProfile.count({ where }),
  ]);

  return paginateResult({
    items: rows.map(formatTeacher),
    totalItems,
    page,
    pageSize,
  });
}

export async function getTeacherById(id) {
  const profile = await prisma.teacherProfile.findUnique({
    where: { id },
    include: TEACHER_INCLUDE,
  });
  if (!profile || profile.user.deletedAt) throw notFound('معلم مورد نظر یافت نشد.');
  return formatTeacher(profile);
}

export async function createTeacher(data, context = {}) {
  const [existingNational, existingCode] = await Promise.all([
    prisma.user.findUnique({ where: { nationalId: data.nationalId }, select: { id: true } }),
    prisma.teacherProfile.findUnique({
      where: { employeeCode: data.employeeCode },
      select: { id: true },
    }),
  ]);

  if (existingNational) {
    throw conflict('کاربری با این شناسه ملی قبلاً ثبت شده است.');
  }
  if (existingCode) {
    throw conflict('کد پرسنلی معلم تکراری است.');
  }

  const passwordHash = await hashPassword(truncateForBcrypt(data.nationalId));

  const created = await withTransaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        nationalId: data.nationalId,
        passwordHash,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email ?? null,
        phone: data.phone ?? null,
        role: ROLES.TEACHER,
        isActive: data.status !== 'INACTIVE',
        mustChangePassword: true,
      },
    });

    return tx.teacherProfile.create({
      data: {
        userId: user.id,
        employeeCode: data.employeeCode,
        specialty: data.specialty ?? null,
        status: data.status ?? 'ACTIVE',
        ...(data.hiredAt ? { hiredAt: data.hiredAt } : {}),
      },
      include: TEACHER_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'USER_CREATED',
    entityType: 'TeacherProfile',
    entityId: created.id,
    metadata: { teacherUserId: created.userId, employeeCode: created.employeeCode },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatTeacher(created);
}

export async function updateTeacher(id, data, context = {}) {
  const existing = await prisma.teacherProfile.findUnique({
    where: { id },
    include: { user: { select: { id: true, deletedAt: true } } },
  });
  if (!existing || existing.user.deletedAt) throw notFound('معلم مورد نظر یافت نشد.');

  const updated = await withTransaction(async (tx) => {
    const userPatch = {};
    if (data.firstName !== undefined) userPatch.firstName = data.firstName;
    if (data.lastName !== undefined) userPatch.lastName = data.lastName;
    if (data.email !== undefined) userPatch.email = data.email;
    if (data.phone !== undefined) userPatch.phone = data.phone;
    if (data.status === 'INACTIVE') userPatch.isActive = false;
    if (data.status === 'ACTIVE') userPatch.isActive = true;

    if (Object.keys(userPatch).length > 0) {
      await tx.user.update({
        where: { id: existing.userId },
        data: userPatch,
      });
    }

    return tx.teacherProfile.update({
      where: { id },
      data: {
        ...(data.employeeCode !== undefined ? { employeeCode: data.employeeCode } : {}),
        ...(data.specialty !== undefined ? { specialty: data.specialty } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      },
      include: TEACHER_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'USER_UPDATED',
    entityType: 'TeacherProfile',
    entityId: id,
    metadata: { fields: Object.keys(data) },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatTeacher(updated);
}

export async function deactivateTeacher(id, context = {}) {
  const existing = await prisma.teacherProfile.findUnique({
    where: { id },
    include: { user: { select: { id: true, deletedAt: true } } },
  });
  if (!existing || existing.user.deletedAt) throw notFound('معلم مورد نظر یافت نشد.');

  const now = new Date();
  const updated = await withTransaction(async (tx) => {
    await tx.user.update({
      where: { id: existing.userId },
      data: { isActive: false },
    });

    await tx.refreshToken.updateMany({
      where: { userId: existing.userId, revokedAt: null },
      data: { revokedAt: now },
    });

    return tx.teacherProfile.update({
      where: { id },
      data: { status: 'INACTIVE' },
      include: TEACHER_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'USER_DEACTIVATED',
    entityType: 'TeacherProfile',
    entityId: id,
    metadata: { teacherUserId: existing.userId },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatTeacher(updated);
}

export async function assignTeacherClassSubject(
  teacherProfileId,
  { classroomId, subjectId },
  context = {},
) {
  const [teacher, classroom, subject] = await Promise.all([
    prisma.teacherProfile.findUnique({
      where: { id: teacherProfileId },
      select: { id: true, status: true },
    }),
    prisma.classroom.findUnique({ where: { id: classroomId }, select: { id: true, name: true } }),
    prisma.subject.findUnique({ where: { id: subjectId }, select: { id: true, name: true } }),
  ]);

  if (!teacher) throw notFound('معلم مورد نظر یافت نشد.');
  if (teacher.status === 'INACTIVE') {
    throw conflict('انتساب کلاس یا درس به معلم غیرفعال مجاز نیست.');
  }
  if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');
  if (!subject) throw notFound('درس مورد نظر یافت نشد.');

  const duplicate = await prisma.teacherClass.findUnique({
    where: {
      teacher_class_subject_unique: {
        teacherProfileId,
        classroomId,
        subjectId,
      },
    },
  });
  if (duplicate) {
    throw conflict('این معلم قبلاً برای تدریس این درس در این کلاس منتسب شده است.');
  }

  const created = await prisma.teacherClass.create({
    data: { teacherProfileId, classroomId, subjectId },
    include: {
      classroom: { select: CLASSROOM_SUMMARY_SELECT },
      subject: { select: SUBJECT_SELECT },
    },
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_CREATED',
    entityType: 'TeacherClass',
    entityId: created.id,
    metadata: { teacherProfileId, classroomId, subjectId },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return created;
}

export async function assignTeacherSubjectsBulk(
  teacherProfileId,
  { classroomId, subjectIds },
  context = {},
) {
  const uniqueSubjectIds = [...new Set(subjectIds)];
  const [teacher, classroom, subjects] = await Promise.all([
    prisma.teacherProfile.findUnique({
      where: { id: teacherProfileId },
      select: { id: true, status: true },
    }),
    prisma.classroom.findUnique({ where: { id: classroomId }, select: { id: true } }),
    prisma.subject.findMany({ where: { id: { in: uniqueSubjectIds } }, select: { id: true } }),
  ]);

  if (!teacher) throw notFound('معلم مورد نظر یافت نشد.');
  if (teacher.status === 'INACTIVE') {
    throw conflict('انتساب درس به معلم غیرفعال مجاز نیست.');
  }
  if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');
  if (subjects.length !== uniqueSubjectIds.length) {
    throw notFound('یک یا چند درس انتخابی یافت نشد.');
  }

  const createdAssignments = await withTransaction(async (tx) => {
    const existing = await tx.teacherClass.findMany({
      where: { teacherProfileId, classroomId, subjectId: { in: uniqueSubjectIds } },
      select: { subjectId: true },
    });
    const existingSet = new Set(existing.map((e) => e.subjectId));
    const toCreate = uniqueSubjectIds.filter((sid) => !existingSet.has(sid));

    if (toCreate.length === 0) {
      throw conflict('تمامی دروس انتخاب‌شده قبلاً به این معلم در این کلاس اختصاص یافته‌اند.');
    }

    await tx.teacherClass.createMany({
      data: toCreate.map((subjectId) => ({ teacherProfileId, classroomId, subjectId })),
    });

    return tx.teacherClass.findMany({
      where: { teacherProfileId, classroomId },
      include: {
        classroom: { select: CLASSROOM_SUMMARY_SELECT },
        subject: { select: SUBJECT_SELECT },
      },
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'TeacherProfile',
    entityId: teacherProfileId,
    metadata: { classroomId, subjectCount: uniqueSubjectIds.length },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return createdAssignments;
}

export async function removeTeacherAssignment(teacherProfileId, assignmentId, context = {}) {
  const existing = await prisma.teacherClass.findUnique({
    where: { id: assignmentId },
  });
  if (!existing || existing.teacherProfileId !== teacherProfileId) {
    throw notFound('انتساب آموزشی مورد نظر یافت نشد.');
  }

  await prisma.teacherClass.delete({ where: { id: assignmentId } });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_DELETED',
    entityType: 'TeacherClass',
    entityId: assignmentId,
    metadata: {
      teacherProfileId,
      classroomId: existing.classroomId,
      subjectId: existing.subjectId,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}

export async function getTeacherSchedule(teacherProfileId) {
  const teacher = await prisma.teacherProfile.findUnique({
    where: { id: teacherProfileId },
    select: { id: true, employeeCode: true, user: { select: SAFE_USER_SELECT } },
  });
  if (!teacher) throw notFound('معلم مورد نظر یافت نشد.');

  const slots = await prisma.schedule.findMany({
    where: { teacherProfileId },
    include: {
      classroom: { select: CLASSROOM_SUMMARY_SELECT },
      subject: { select: SUBJECT_SELECT },
    },
    orderBy: [{ dayOfWeek: 'asc' }, { period: 'asc' }],
  });

  return {
    teacher,
    schedule: slots,
  };
}
