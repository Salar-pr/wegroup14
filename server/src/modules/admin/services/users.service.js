/**
 * Admin - A. User Management Service.
 *
 * Handles listing, searching, creating, updating, deactivating/reactivating,
 * resetting passwords, and safely changing non-manager user roles.
 * Never selects or returns `passwordHash` or refresh token hashes.
 */
import { prisma, withTransaction } from '../../../config/database.js';
import { ROLES } from '../../../constants/roles.js';
import { badRequest, conflict, notFound } from '../../../errors/AppError.js';
import { hashPassword, truncateForBcrypt } from '../../../utils/password.js';
import {
  assertManagerAccountProtected,
  assertNotManagerRoleAssignment,
} from '../policies/admin.policies.js';
import {
  paginateResult,
  recordAdminAudit,
  SAFE_USER_SELECT,
  stripSensitiveUserFields,
  toSkipTake,
} from '../repositories/projections.js';

const USER_DETAIL_SELECT = {
  ...SAFE_USER_SELECT,
  studentProfile: {
    select: {
      id: true,
      studentCode: true,
      gradeLevel: true,
      fieldOfStudy: true,
      enrollmentStatus: true,
      classroomId: true,
      classroom: { select: { id: true, name: true, academicYear: true } },
    },
  },
  teacherProfile: {
    select: {
      id: true,
      employeeCode: true,
      specialty: true,
      status: true,
    },
  },
  parentProfile: {
    select: {
      id: true,
      occupation: true,
      address: true,
    },
  },
};

export async function listUsers(query) {
  const { page, pageSize, search, role, isActive } = query;
  const where = { deletedAt: null };

  if (role) where.role = role;
  if (typeof isActive === 'boolean') where.isActive = isActive;
  if (search) {
    where.OR = [
      { firstName: { contains: search, mode: 'insensitive' } },
      { lastName: { contains: search, mode: 'insensitive' } },
      { nationalId: { contains: search } },
      { email: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search } },
    ];
  }

  const { skip, take } = toSkipTake({ page, pageSize });
  const [items, totalItems] = await Promise.all([
    prisma.user.findMany({
      where,
      select: USER_DETAIL_SELECT,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.user.count({ where }),
  ]);

  return paginateResult({
    items: items.map(stripSensitiveUserFields),
    totalItems,
    page,
    pageSize,
  });
}

export async function getUserById(id) {
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: USER_DETAIL_SELECT,
  });
  if (!user) throw notFound('کاربر مورد نظر یافت نشد.');
  return stripSensitiveUserFields(user);
}

export async function createUser(data, context = {}) {
  assertNotManagerRoleAssignment(data.role, { actorId: context.actorId });

  const existing = await prisma.user.findUnique({
    where: { nationalId: data.nationalId },
    select: { id: true },
  });
  if (existing) {
    throw conflict('کاربری با این شناسه ملی قبلاً ثبت شده است.');
  }

  const rawInitialPassword = data.initialPassword ?? data.nationalId;
  const passwordHash = await hashPassword(truncateForBcrypt(rawInitialPassword));

  const created = await withTransaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        nationalId: data.nationalId,
        passwordHash,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email ?? null,
        phone: data.phone ?? null,
        role: data.role,
        isActive: true,
        mustChangePassword: true,
      },
      select: SAFE_USER_SELECT,
    });

    if (data.role === ROLES.STUDENT) {
      const studentCode = data.studentCode ?? `STU-${data.nationalId.slice(-6)}`;
      await tx.studentProfile.create({
        data: {
          userId: user.id,
          studentCode,
          gradeLevel: data.gradeLevel ?? 'پایه دهم',
        },
      });
    } else if (data.role === ROLES.TEACHER) {
      const employeeCode = data.employeeCode ?? `TCH-${data.nationalId.slice(-6)}`;
      await tx.teacherProfile.create({
        data: {
          userId: user.id,
          employeeCode,
          specialty: data.specialty ?? null,
        },
      });
    } else if (data.role === ROLES.PARENT) {
      await tx.parentProfile.create({
        data: {
          userId: user.id,
          occupation: data.occupation ?? null,
        },
      });
    }

    return tx.user.findUnique({ where: { id: user.id }, select: USER_DETAIL_SELECT });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'USER_CREATED',
    entityType: 'User',
    entityId: created.id,
    metadata: { role: created.role, nationalId: created.nationalId },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return stripSensitiveUserFields(created);
}

export async function updateUser(id, data, context = {}) {
  const existing = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: SAFE_USER_SELECT,
  });
  if (!existing) throw notFound('کاربر مورد نظر یافت نشد.');

  const updated = await prisma.user.update({
    where: { id },
    data: {
      ...(data.firstName !== undefined ? { firstName: data.firstName } : {}),
      ...(data.lastName !== undefined ? { lastName: data.lastName } : {}),
      ...(data.email !== undefined ? { email: data.email } : {}),
      ...(data.phone !== undefined ? { phone: data.phone } : {}),
    },
    select: USER_DETAIL_SELECT,
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'USER_UPDATED',
    entityType: 'User',
    entityId: id,
    metadata: { fields: Object.keys(data) },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return stripSensitiveUserFields(updated);
}

export async function setUserActivation(id, isActive, context = {}) {
  const existing = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: SAFE_USER_SELECT,
  });
  if (!existing) throw notFound('کاربر مورد نظر یافت نشد.');

  if (!isActive) {
    assertManagerAccountProtected(existing, context.actorId, 'deactivate');
  }

  const updated = await withTransaction(async (tx) => {
    const user = await tx.user.update({
      where: { id },
      data: { isActive },
      select: USER_DETAIL_SELECT,
    });

    if (!isActive) {
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      if (existing.role === ROLES.TEACHER) {
        await tx.teacherProfile.updateMany({
          where: { userId: id },
          data: { status: 'INACTIVE' },
        });
      }
    } else if (existing.role === ROLES.TEACHER) {
      await tx.teacherProfile.updateMany({
        where: { userId: id, status: 'INACTIVE' },
        data: { status: 'ACTIVE' },
      });
    }

    return user;
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: isActive ? 'USER_UPDATED' : 'USER_DEACTIVATED',
    entityType: 'User',
    entityId: id,
    metadata: { isActive },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return stripSensitiveUserFields(updated);
}

export async function resetUserPassword(id, body = {}, context = {}) {
  const existing = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, nationalId: true, role: true },
  });
  if (!existing) throw notFound('کاربر مورد نظر یافت نشد.');

  const rawPassword = body.newPassword ?? existing.nationalId;
  const passwordHash = await hashPassword(truncateForBcrypt(rawPassword));
  const now = new Date();

  await withTransaction(async (tx) => {
    await tx.user.update({
      where: { id },
      data: {
        passwordHash,
        mustChangePassword: true,
        passwordChangedAt: now,
      },
    });

    await tx.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: now },
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'PASSWORD_RESET',
    entityType: 'User',
    entityId: id,
    metadata: { resetToNationalId: !body.newPassword },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return {
    userId: existing.id,
    mustChangePassword: true,
    resetToNationalId: !body.newPassword,
  };
}

export async function changeUserRole(id, body, context = {}) {
  assertNotManagerRoleAssignment(body.role, {
    actorId: context.actorId,
    targetUserId: id,
  });

  const existing = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: USER_DETAIL_SELECT,
  });
  if (!existing) throw notFound('کاربر مورد نظر یافت نشد.');

  assertManagerAccountProtected(existing, context.actorId, 'changeRole');

  if (existing.role === body.role) {
    return stripSensitiveUserFields(existing);
  }

  if (existing.role === ROLES.STUDENT && existing.studentProfile?.classroomId) {
    throw badRequest('ابتدا دانش‌آموز را از کلاس فعلی خارج کنید و سپس نقش او را تغییر دهید.');
  }

  const now = new Date();
  const updated = await withTransaction(async (tx) => {
    await tx.user.update({
      where: { id },
      data: { role: body.role },
    });

    await tx.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: now },
    });

    if (body.role === ROLES.STUDENT && !existing.studentProfile) {
      await tx.studentProfile.create({
        data: {
          userId: id,
          studentCode: body.studentCode ?? `STU-${existing.nationalId.slice(-6)}`,
          gradeLevel: body.gradeLevel ?? 'پایه دهم',
        },
      });
    } else if (body.role === ROLES.TEACHER && !existing.teacherProfile) {
      await tx.teacherProfile.create({
        data: {
          userId: id,
          employeeCode: body.employeeCode ?? `TCH-${existing.nationalId.slice(-6)}`,
        },
      });
    } else if (body.role === ROLES.PARENT && !existing.parentProfile) {
      await tx.parentProfile.create({
        data: { userId: id },
      });
    }

    return tx.user.findUnique({ where: { id }, select: USER_DETAIL_SELECT });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'ROLE_CHANGED',
    entityType: 'User',
    entityId: id,
    metadata: { previousRole: existing.role, newRole: body.role },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return stripSensitiveUserFields(updated);
}
