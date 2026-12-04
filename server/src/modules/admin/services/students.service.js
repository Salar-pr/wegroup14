/**
 * Admin - B. Student Management Service.
 */
import { prisma, withTransaction } from '../../../config/database.js';
import { ROLES } from '../../../constants/roles.js';
import { conflict, notFound } from '../../../errors/AppError.js';
import { hashPassword, truncateForBcrypt } from '../../../utils/password.js';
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
  SAFE_USER_SELECT,
  SUBJECT_SELECT,
  toSkipTake,
} from '../repositories/projections.js';

const STUDENT_INCLUDE = {
  user: { select: { ...SAFE_USER_SELECT, deletedAt: true } },
  classroom: {
    select: {
      ...CLASSROOM_SUMMARY_SELECT,
      homeroomTeacher: {
        select: {
          id: true,
          employeeCode: true,
          user: { select: COMPACT_USER_SELECT },
        },
      },
    },
  },
  parents: {
    include: {
      parentProfile: {
        include: { user: { select: COMPACT_USER_SELECT } },
      },
    },
  },
};

function formatStudent(profile) {
  const safeUser = { ...profile.user };
  delete safeUser.deletedAt;
  delete safeUser.passwordHash;

  return {
    id: profile.id,
    userId: profile.userId,
    studentCode: profile.studentCode,
    gradeLevel: profile.gradeLevel,
    fieldOfStudy: profile.fieldOfStudy,
    guardianName: profile.guardianName,
    guardianPhone: profile.guardianPhone,
    address: profile.address,
    enrollmentStatus: profile.enrollmentStatus,
    gpa: profile.gpa !== null && profile.gpa !== undefined ? Number(profile.gpa) : null,
    enrolledAt: profile.enrolledAt,
    classroomId: profile.classroomId,
    user: safeUser,
    classroom: profile.classroom ?? null,
    parents: (profile.parents ?? []).map((link) => ({
      id: link.id,
      parentProfileId: link.parentProfileId,
      relation: link.relation,
      isPrimary: link.isPrimary,
      occupation: link.parentProfile?.occupation ?? null,
      address: link.parentProfile?.address ?? null,
      user: link.parentProfile?.user ?? null,
    })),
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

export async function assertClassroomHasCapacity(tx, classroomId, excludeStudentId = null) {
  const classroom = await tx.classroom.findUnique({
    where: { id: classroomId },
    select: { id: true, name: true, capacity: true, gradeLevel: true },
  });
  if (!classroom) throw notFound('کلاس مورد نظر یافت نشد.');

  const enrolledCount = await tx.studentProfile.count({
    where: {
      classroomId,
      enrollmentStatus: 'ACTIVE',
      ...(excludeStudentId ? { id: { not: excludeStudentId } } : {}),
    },
  });

  if (enrolledCount >= classroom.capacity) {
    throw conflict(
      `ظرفیت کلاس «${classroom.name}» تکمیل است (${enrolledCount}/${classroom.capacity}).`,
    );
  }

  return classroom;
}

export async function listStudents(query) {
  const { page, pageSize, search, classroomId, gradeLevel, enrollmentStatus, isActive } = query;
  const where = {
    user: {
      deletedAt: null,
      ...(typeof isActive === 'boolean' ? { isActive } : {}),
    },
  };

  if (classroomId) where.classroomId = classroomId;
  if (gradeLevel) where.gradeLevel = gradeLevel;
  if (enrollmentStatus) where.enrollmentStatus = enrollmentStatus;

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
      include: STUDENT_INCLUDE,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.studentProfile.count({ where }),
  ]);

  return paginateResult({
    items: rows.map(formatStudent),
    totalItems,
    page,
    pageSize,
  });
}

export async function getStudentById(id) {
  const profile = await prisma.studentProfile.findUnique({
    where: { id },
    include: STUDENT_INCLUDE,
  });
  if (!profile || profile.user.deletedAt) throw notFound('دانش‌آموز مورد نظر یافت نشد.');
  return formatStudent(profile);
}

export async function createStudent(data, context = {}) {
  const [existingNational, existingCode] = await Promise.all([
    prisma.user.findUnique({ where: { nationalId: data.nationalId }, select: { id: true } }),
    prisma.studentProfile.findUnique({
      where: { studentCode: data.studentCode },
      select: { id: true },
    }),
  ]);

  if (existingNational) {
    throw conflict('کاربری با این شناسه ملی قبلاً در سامانه ثبت شده است.');
  }
  if (existingCode) {
    throw conflict('کد دانش‌آموزی تکراری است.');
  }

  const passwordHash = await hashPassword(truncateForBcrypt(data.nationalId));

  const created = await withTransaction(async (tx) => {
    if (data.classroomId) {
      await assertClassroomHasCapacity(tx, data.classroomId);
    }

    const user = await tx.user.create({
      data: {
        nationalId: data.nationalId,
        passwordHash,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email ?? null,
        phone: data.phone ?? null,
        role: ROLES.STUDENT,
        isActive: true,
        mustChangePassword: true,
      },
    });

    return tx.studentProfile.create({
      data: {
        userId: user.id,
        studentCode: data.studentCode,
        classroomId: data.classroomId ?? null,
        gradeLevel: data.gradeLevel,
        fieldOfStudy: data.fieldOfStudy ?? null,
        guardianName: data.guardianName ?? null,
        guardianPhone: data.guardianPhone ?? null,
        address: data.address ?? null,
        gpa: data.gpa ?? null,
        ...(data.enrolledAt ? { enrolledAt: data.enrolledAt } : {}),
      },
      include: STUDENT_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'USER_CREATED',
    entityType: 'StudentProfile',
    entityId: created.id,
    metadata: {
      studentUserId: created.userId,
      studentCode: created.studentCode,
      classroomId: created.classroomId,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatStudent(created);
}

export async function updateStudent(id, data, context = {}) {
  const existing = await prisma.studentProfile.findUnique({
    where: { id },
    include: { user: { select: { id: true, deletedAt: true } } },
  });
  if (!existing || existing.user.deletedAt) throw notFound('دانش‌آموز مورد نظر یافت نشد.');

  const updated = await withTransaction(async (tx) => {
    if (
      data.classroomId !== undefined &&
      data.classroomId !== null &&
      data.classroomId !== existing.classroomId
    ) {
      await assertClassroomHasCapacity(tx, data.classroomId, id);
    }

    if (
      data.firstName !== undefined ||
      data.lastName !== undefined ||
      data.email !== undefined ||
      data.phone !== undefined
    ) {
      await tx.user.update({
        where: { id: existing.userId },
        data: {
          ...(data.firstName !== undefined ? { firstName: data.firstName } : {}),
          ...(data.lastName !== undefined ? { lastName: data.lastName } : {}),
          ...(data.email !== undefined ? { email: data.email } : {}),
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
        },
      });
    }

    return tx.studentProfile.update({
      where: { id },
      data: {
        ...(data.studentCode !== undefined ? { studentCode: data.studentCode } : {}),
        ...(data.classroomId !== undefined ? { classroomId: data.classroomId } : {}),
        ...(data.gradeLevel !== undefined ? { gradeLevel: data.gradeLevel } : {}),
        ...(data.fieldOfStudy !== undefined ? { fieldOfStudy: data.fieldOfStudy } : {}),
        ...(data.guardianName !== undefined ? { guardianName: data.guardianName } : {}),
        ...(data.guardianPhone !== undefined ? { guardianPhone: data.guardianPhone } : {}),
        ...(data.address !== undefined ? { address: data.address } : {}),
        ...(data.enrollmentStatus !== undefined ? { enrollmentStatus: data.enrollmentStatus } : {}),
        ...(data.gpa !== undefined ? { gpa: data.gpa } : {}),
      },
      include: STUDENT_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'USER_UPDATED',
    entityType: 'StudentProfile',
    entityId: id,
    metadata: { fields: Object.keys(data) },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatStudent(updated);
}

export async function deactivateStudent(id, context = {}) {
  const existing = await prisma.studentProfile.findUnique({
    where: { id },
    include: { user: { select: { id: true, deletedAt: true } } },
  });
  if (!existing || existing.user.deletedAt) throw notFound('دانش‌آموز مورد نظر یافت نشد.');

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

    return tx.studentProfile.update({
      where: { id },
      data: { enrollmentStatus: 'SUSPENDED' },
      include: STUDENT_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'USER_DEACTIVATED',
    entityType: 'StudentProfile',
    entityId: id,
    metadata: { studentUserId: existing.userId },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatStudent(updated);
}

export async function assignStudentToClassroom(id, classroomId, context = {}) {
  const existing = await prisma.studentProfile.findUnique({
    where: { id },
    select: { id: true, classroomId: true },
  });
  if (!existing) throw notFound('دانش‌آموز مورد نظر یافت نشد.');

  const updated = await withTransaction(async (tx) => {
    if (classroomId) {
      await assertClassroomHasCapacity(tx, classroomId, id);
    }

    return tx.studentProfile.update({
      where: { id },
      data: { classroomId },
      include: STUDENT_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'StudentProfile',
    entityId: id,
    metadata: { previousClassroomId: existing.classroomId, classroomId },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatStudent(updated);
}

export async function assignParentToStudent(studentId, data, context = {}) {
  const student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    select: { id: true },
  });
  if (!student) throw notFound('دانش‌آموز مورد نظر یافت نشد.');

  let newParentPasswordHash = null;
  if (!data.parentProfileId && data.parentNationalId) {
    newParentPasswordHash = await hashPassword(truncateForBcrypt(data.parentNationalId));
  }

  const updated = await withTransaction(async (tx) => {
    let parentProfileId = data.parentProfileId;

    if (parentProfileId) {
      const parentProfile = await tx.parentProfile.findUnique({
        where: { id: parentProfileId },
        select: { id: true },
      });
      if (!parentProfile) throw notFound('پروفایل ولی مورد نظر یافت نشد.');
    } else {
      const existingUser = await tx.user.findUnique({
        where: { nationalId: data.parentNationalId },
        include: { parentProfile: true },
      });

      if (existingUser) {
        if (existingUser.role !== ROLES.PARENT) {
          throw conflict('کاربر موجود با این شناسه ملی دارای نقش ولی (PARENT) نیست.');
        }
        if (existingUser.parentProfile) {
          parentProfileId = existingUser.parentProfile.id;
        } else {
          const createdParent = await tx.parentProfile.create({
            data: {
              userId: existingUser.id,
              occupation: data.occupation ?? null,
              address: data.address ?? null,
            },
          });
          parentProfileId = createdParent.id;
        }
      } else {
        const parentUser = await tx.user.create({
          data: {
            nationalId: data.parentNationalId,
            passwordHash: newParentPasswordHash,
            firstName: data.parentFirstName,
            lastName: data.parentLastName,
            phone: data.parentPhone ?? null,
            email: data.parentEmail ?? null,
            role: ROLES.PARENT,
            isActive: true,
            mustChangePassword: true,
          },
        });
        const createdParent = await tx.parentProfile.create({
          data: {
            userId: parentUser.id,
            occupation: data.occupation ?? null,
            address: data.address ?? null,
          },
        });
        parentProfileId = createdParent.id;
      }
    }

    const existingLink = await tx.parentStudent.findUnique({
      where: {
        parent_student_unique: {
          parentProfileId,
          studentProfileId: studentId,
        },
      },
    });
    if (existingLink) {
      throw conflict('این ولی قبلاً به این دانش‌آموز متصل شده است.');
    }

    if (data.isPrimary) {
      await tx.parentStudent.updateMany({
        where: { studentProfileId: studentId, isPrimary: true },
        data: { isPrimary: false },
      });
    }

    await tx.parentStudent.create({
      data: {
        parentProfileId,
        studentProfileId: studentId,
        relation: data.relation,
        isPrimary: data.isPrimary,
      },
    });

    return tx.studentProfile.findUnique({
      where: { id: studentId },
      include: STUDENT_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'StudentProfile',
    entityId: studentId,
    metadata: { relation: data.relation },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatStudent(updated);
}

export async function removeParentFromStudent(studentId, parentProfileId, context = {}) {
  const link = await prisma.parentStudent.findUnique({
    where: {
      parent_student_unique: {
        parentProfileId,
        studentProfileId: studentId,
      },
    },
  });
  if (!link) throw notFound('ارتباط ولی و دانش‌آموز یافت نشد.');

  await prisma.parentStudent.delete({ where: { id: link.id } });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_DELETED',
    entityType: 'ParentStudent',
    entityId: link.id,
    metadata: { studentId, unlinkedParentProfileId: parentProfileId },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}

export async function getStudentAcademicHistory(id) {
  const profile = await prisma.studentProfile.findUnique({
    where: { id },
    include: STUDENT_INCLUDE,
  });
  if (!profile || profile.user.deletedAt) throw notFound('دانش‌آموز مورد نظر یافت نشد.');

  const [grades, attendanceRecords, submissions, payments] = await Promise.all([
    prisma.grade.findMany({
      where: { studentProfileId: id },
      include: {
        subject: { select: SUBJECT_SELECT },
        classroom: { select: { id: true, name: true, academicYear: true } },
        teacherProfile: { select: { id: true, user: { select: COMPACT_USER_SELECT } } },
      },
      orderBy: { recordedAt: 'desc' },
    }),
    prisma.attendance.findMany({
      where: { studentProfileId: id },
      include: {
        subject: { select: SUBJECT_SELECT },
        classroom: { select: { id: true, name: true } },
      },
      orderBy: { attendanceDate: 'desc' },
    }),
    prisma.homeworkSubmission.findMany({
      where: { studentProfileId: id },
      include: {
        homework: {
          include: {
            subject: { select: SUBJECT_SELECT },
            classroom: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.payment.findMany({
      where: { studentProfileId: id },
      orderBy: { dueDate: 'desc' },
    }),
  ]);

  const subjectAverages = computeSubjectAverages(grades);
  const overallAverage = computeOverallAverage(subjectAverages);
  const attendanceStats = computeAttendanceStats(attendanceRecords);
  const outstandingBalance = payments
    .filter((p) => p.status === 'PENDING' || p.status === 'OVERDUE')
    .reduce((sum, p) => sum + Number(p.amount), 0);

  return {
    student: formatStudent(profile),
    academics: {
      overallAverage,
      subjectAverages,
      grades: grades.map((g) => ({
        id: g.id,
        title: g.title,
        type: g.type,
        score: Number(g.score),
        maxScore: Number(g.maxScore),
        coefficient: g.coefficient,
        recordedAt: g.recordedAt,
        subject: g.subject,
        classroom: g.classroom,
        teacher: g.teacherProfile?.user ?? null,
      })),
    },
    attendance: {
      stats: attendanceStats,
      records: attendanceRecords.map((r) => ({
        id: r.id,
        attendanceDate: r.attendanceDate,
        status: r.status,
        note: r.note,
        subject: r.subject,
        classroom: r.classroom,
      })),
    },
    homeworkSubmissions: submissions.map((s) => ({
      id: s.id,
      status: s.status,
      submittedAt: s.submittedAt,
      score: s.score !== null ? Number(s.score) : null,
      feedback: s.feedback,
      homework: {
        id: s.homework.id,
        title: s.homework.title,
        dueDate: s.homework.dueDate,
        maxScore: Number(s.homework.maxScore),
        subject: s.homework.subject,
        classroom: s.homework.classroom,
      },
    })),
    finance: {
      outstandingBalance,
      payments: payments.map((p) => ({
        ...p,
        amount: Number(p.amount),
      })),
    },
  };
}
