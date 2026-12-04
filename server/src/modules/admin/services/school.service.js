/**
 * Admin — I. Announcements, J. Finance, K. Dashboard & L. School Settings Services.
 */
import crypto from 'node:crypto';
import { prisma, withTransaction } from '../../../config/database.js';
import { badRequest, conflict, notFound } from '../../../errors/AppError.js';
import { computeAttendanceStats } from '../../common/academic.js';
import {
  CLASSROOM_SUMMARY_SELECT,
  COMPACT_USER_SELECT,
  paginateResult,
  recordAdminAudit,
  round2,
  toSkipTake,
  toUtcDateOnly,
} from '../repositories/projections.js';

const ANNOUNCEMENT_INCLUDE = {
  author: { select: COMPACT_USER_SELECT },
  audiences: { select: { audience: true } },
  classrooms: {
    include: { classroom: { select: CLASSROOM_SUMMARY_SELECT } },
  },
};

export function formatAnnouncementAdmin(item) {
  const now = new Date();
  const isArchived = Boolean(item.expiresAt && item.expiresAt <= now);
  return {
    id: item.id,
    title: item.title,
    body: item.body,
    priority: item.priority,
    isPinned: item.isPinned,
    isArchived,
    publishedAt: item.publishedAt,
    expiresAt: item.expiresAt,
    authorUserId: item.authorUserId,
    author: item.author,
    audiences: (item.audiences ?? []).map((a) => a.audience),
    classrooms: (item.classrooms ?? []).map((c) => c.classroom),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

/* ───────────────────────── I. Announcements ───────────────────────── */

export async function listAnnouncements(query) {
  const { page, pageSize, audience, classroomId, priority, includeArchived } = query;
  const where = {};

  if (priority) where.priority = priority;
  if (audience) where.audiences = { some: { audience } };
  if (classroomId) where.classrooms = { some: { classroomId } };
  if (!includeArchived) {
    const now = new Date();
    where.OR = [{ expiresAt: null }, { expiresAt: { gt: now } }];
  }

  const { skip, take } = toSkipTake({ page, pageSize });
  const [rows, totalItems] = await Promise.all([
    prisma.announcement.findMany({
      where,
      include: ANNOUNCEMENT_INCLUDE,
      orderBy: [{ isPinned: 'desc' }, { publishedAt: 'desc' }],
      skip,
      take,
    }),
    prisma.announcement.count({ where }),
  ]);

  return paginateResult({
    items: rows.map(formatAnnouncementAdmin),
    totalItems,
    page,
    pageSize,
  });
}

export async function getAnnouncementById(id) {
  const item = await prisma.announcement.findUnique({
    where: { id },
    include: ANNOUNCEMENT_INCLUDE,
  });
  if (!item) throw notFound('اطلاعیه مورد نظر یافت نشد.');
  return formatAnnouncementAdmin(item);
}

export async function createAnnouncement(data, context = {}) {
  const uniqueAudiences = [...new Set(data.audiences ?? [])];
  const uniqueClassroomIds = [...new Set(data.classroomIds ?? [])];

  if (uniqueAudiences.length === 0 && uniqueClassroomIds.length === 0) {
    throw badRequest('حداقل یک مخاطب یا کلاس باید مشخص شود.');
  }

  if (uniqueClassroomIds.length > 0) {
    const foundClasses = await prisma.classroom.count({
      where: { id: { in: uniqueClassroomIds } },
    });
    if (foundClasses !== uniqueClassroomIds.length) {
      throw notFound('یک یا چند کلاس هدف یافت نشد.');
    }
  }

  const created = await prisma.announcement.create({
    data: {
      title: data.title,
      body: data.body,
      priority: data.priority ?? 'NORMAL',
      isPinned: Boolean(data.isPinned),
      authorUserId: context.actorId,
      publishedAt: data.publishedAt ?? new Date(),
      expiresAt: data.expiresAt ?? null,
      audiences: {
        create: uniqueAudiences.map((audience) => ({ audience })),
      },
      classrooms: {
        create: uniqueClassroomIds.map((classroomId) => ({ classroomId })),
      },
    },
    include: ANNOUNCEMENT_INCLUDE,
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_CREATED',
    entityType: 'Announcement',
    entityId: created.id,
    metadata: {
      priority: created.priority,
      audiences: uniqueAudiences,
      classroomIds: uniqueClassroomIds,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatAnnouncementAdmin(created);
}

export async function updateAnnouncement(id, data, context = {}) {
  const existing = await prisma.announcement.findUnique({
    where: { id },
    include: { audiences: true, classrooms: true },
  });
  if (!existing) throw notFound('اطلاعیه مورد نظر یافت نشد.');

  const nextAudiences =
    data.audiences !== undefined
      ? [...new Set(data.audiences)]
      : existing.audiences.map((a) => a.audience);
  const nextClassroomIds =
    data.classroomIds !== undefined
      ? [...new Set(data.classroomIds)]
      : existing.classrooms.map((c) => c.classroomId);

  if (nextAudiences.length === 0 && nextClassroomIds.length === 0) {
    throw badRequest('اطلاعیه نمی‌تواند بدون هیچ مخاطب یا کلاس هدف باقی بماند.');
  }

  if (data.classroomIds !== undefined && nextClassroomIds.length > 0) {
    const foundClasses = await prisma.classroom.count({
      where: { id: { in: nextClassroomIds } },
    });
    if (foundClasses !== nextClassroomIds.length) {
      throw notFound('یک یا چند کلاس هدف یافت نشد.');
    }
  }

  const updated = await withTransaction(async (tx) => {
    if (data.audiences !== undefined) {
      await tx.announcementAudience.deleteMany({ where: { announcementId: id } });
      if (nextAudiences.length > 0) {
        await tx.announcementAudience.createMany({
          data: nextAudiences.map((audience) => ({ announcementId: id, audience })),
        });
      }
    }

    if (data.classroomIds !== undefined) {
      await tx.announcementClassroom.deleteMany({ where: { announcementId: id } });
      if (nextClassroomIds.length > 0) {
        await tx.announcementClassroom.createMany({
          data: nextClassroomIds.map((classroomId) => ({ announcementId: id, classroomId })),
        });
      }
    }

    return tx.announcement.update({
      where: { id },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.body !== undefined ? { body: data.body } : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(data.isPinned !== undefined ? { isPinned: data.isPinned } : {}),
        ...(data.publishedAt !== undefined ? { publishedAt: data.publishedAt } : {}),
        ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt } : {}),
      },
      include: ANNOUNCEMENT_INCLUDE,
    });
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Announcement',
    entityId: id,
    metadata: { fields: Object.keys(data) },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatAnnouncementAdmin(updated);
}

export async function publishAnnouncement(id, context = {}) {
  const existing = await prisma.announcement.findUnique({ where: { id } });
  if (!existing) throw notFound('اطلاعیه مورد نظر یافت نشد.');

  const now = new Date();
  const clearExpired = existing.expiresAt && existing.expiresAt <= now;

  const updated = await prisma.announcement.update({
    where: { id },
    data: {
      publishedAt: now,
      ...(clearExpired ? { expiresAt: null } : {}),
    },
    include: ANNOUNCEMENT_INCLUDE,
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Announcement',
    entityId: id,
    metadata: { republished: true },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatAnnouncementAdmin(updated);
}

export async function archiveAnnouncement(id, context = {}) {
  const existing = await prisma.announcement.findUnique({ where: { id } });
  if (!existing) throw notFound('اطلاعیه مورد نظر یافت نشد.');

  const now = new Date();
  const updated = await prisma.announcement.update({
    where: { id },
    data: {
      expiresAt: now,
      isPinned: false,
    },
    include: ANNOUNCEMENT_INCLUDE,
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Announcement',
    entityId: id,
    metadata: { archivedAt: now.toISOString() },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatAnnouncementAdmin(updated);
}

export async function deleteAnnouncement(id, context = {}) {
  const existing = await prisma.announcement.findUnique({ where: { id } });
  if (!existing) throw notFound('اطلاعیه مورد نظر یافت نشد.');

  await prisma.announcement.delete({ where: { id } });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_DELETED',
    entityType: 'Announcement',
    entityId: id,
    metadata: {},
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });
}

/* ───────────────────────── J. Finance & Payments ───────────────────────── */

const PAYMENT_INCLUDE = {
  studentProfile: {
    select: {
      id: true,
      studentCode: true,
      gradeLevel: true,
      classroomId: true,
      classroom: { select: { id: true, name: true, academicYear: true } },
      user: { select: COMPACT_USER_SELECT },
    },
  },
};

function formatPayment(payment) {
  return {
    id: payment.id,
    studentProfileId: payment.studentProfileId,
    title: payment.title,
    amount: Number(payment.amount),
    dueDate: payment.dueDate,
    paidAt: payment.paidAt,
    status: payment.status,
    method: payment.method,
    receiptNo: payment.receiptNo,
    academicYear: payment.academicYear,
    notes: payment.notes,
    student: payment.studentProfile,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}

function normalizePaidAtForStatus(status, requestedPaidAt) {
  if (status === 'PAID') {
    return requestedPaidAt ?? new Date();
  }
  return null;
}

export async function listPayments(query) {
  const { page, pageSize, studentProfileId, classroomId, status, academicYear } = query;
  const where = {};

  if (studentProfileId) where.studentProfileId = studentProfileId;
  if (status) where.status = status;
  if (academicYear) where.academicYear = academicYear;
  if (classroomId) {
    where.studentProfile = { classroomId };
  }

  const { skip, take } = toSkipTake({ page, pageSize });
  const [rows, totalItems] = await Promise.all([
    prisma.payment.findMany({
      where,
      include: PAYMENT_INCLUDE,
      orderBy: [{ dueDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.payment.count({ where }),
  ]);

  return paginateResult({
    items: rows.map(formatPayment),
    totalItems,
    page,
    pageSize,
  });
}

export async function getPaymentById(id) {
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: PAYMENT_INCLUDE,
  });
  if (!payment) throw notFound('رکورد شهریه/پرداخت یافت نشد.');
  return formatPayment(payment);
}

export async function createPayment(data, context = {}) {
  const student = await prisma.studentProfile.findUnique({
    where: { id: data.studentProfileId },
    select: { id: true },
  });
  if (!student) throw notFound('دانش‌آموز مورد نظر یافت نشد.');

  if (data.receiptNo) {
    const dupReceipt = await prisma.payment.findUnique({
      where: { receiptNo: data.receiptNo },
      select: { id: true },
    });
    if (dupReceipt) throw conflict('شماره رسید قبلاً ثبت شده است.');
  }

  const status = data.status ?? 'PENDING';
  const paidAt = normalizePaidAtForStatus(status, data.paidAt);

  const created = await prisma.payment.create({
    data: {
      studentProfileId: data.studentProfileId,
      title: data.title,
      amount: round2(data.amount),
      dueDate: toUtcDateOnly(data.dueDate),
      status,
      paidAt,
      method: status === 'PAID' ? data.method ?? 'CASH' : data.method ?? null,
      receiptNo: data.receiptNo ?? null,
      academicYear: data.academicYear,
      notes: data.notes ?? null,
    },
    include: PAYMENT_INCLUDE,
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_CREATED',
    entityType: 'Payment',
    entityId: created.id,
    metadata: {
      studentProfileId: created.studentProfileId,
      amount: Number(created.amount),
      status: created.status,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatPayment(created);
}

export async function settlePayment(id, body, context = {}) {
  const existing = await prisma.payment.findUnique({
    where: { id },
  });
  if (!existing) throw notFound('رکورد شهریه/پرداخت یافت نشد.');

  if (existing.status === 'PAID') {
    throw conflict('این رکورد شهریه قبلاً تسویه شده است.');
  }
  if (existing.status === 'CANCELLED') {
    throw conflict('امکان ثبت پرداخت برای رکورد لغوشده وجود ندارد.');
  }

  const fullAmount = Number(existing.amount);
  const paidAmount = body.paidAmount !== undefined ? round2(body.paidAmount) : fullAmount;

  if (paidAmount <= 0 || paidAmount > fullAmount) {
    throw badRequest(`مبلغ پرداختی باید بزرگ‌تر از صفر و حداکثر برابر ${fullAmount} باشد.`);
  }

  const receiptNo =
    body.receiptNo ??
    `RCP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

  const dupReceipt = await prisma.payment.findUnique({
    where: { receiptNo },
    select: { id: true },
  });
  if (dupReceipt) throw conflict('شماره رسید تکراری است.');

  const paidAt = body.paidAt ?? new Date();
  const isPartial = paidAmount < fullAmount;

  const result = await withTransaction(async (tx) => {
    const settled = await tx.payment.update({
      where: { id },
      data: {
        amount: paidAmount,
        status: 'PAID',
        paidAt,
        method: body.method ?? 'CARD',
        receiptNo,
        notes:
          body.notes ??
          (isPartial
            ? `${existing.notes ? existing.notes + ' | ' : ''}تسویه بخشی از شهریه (${paidAmount} از ${fullAmount})`
            : existing.notes),
      },
      include: PAYMENT_INCLUDE,
    });

    let remainderPayment = null;
    if (isPartial) {
      const remainingAmount = round2(fullAmount - paidAmount);
      remainderPayment = await tx.payment.create({
        data: {
          studentProfileId: existing.studentProfileId,
          title: `${existing.title} (مانده بدهی)`,
          amount: remainingAmount,
          dueDate: existing.dueDate,
          status: existing.status === 'OVERDUE' ? 'OVERDUE' : 'PENDING',
          paidAt: null,
          academicYear: existing.academicYear,
          notes: `مانده از رکورد ${existing.id}`,
        },
        include: PAYMENT_INCLUDE,
      });
    }

    return { settled, remainderPayment };
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Payment',
    entityId: id,
    metadata: {
      paidAmount,
      fullAmount,
      isPartial,
      remainderPaymentId: result.remainderPayment?.id ?? null,
      method: result.settled.method,
      receiptNo,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return {
    payment: formatPayment(result.settled),
    remainderPayment: result.remainderPayment ? formatPayment(result.remainderPayment) : null,
  };
}

export async function updatePayment(id, data, context = {}) {
  const existing = await prisma.payment.findUnique({ where: { id } });
  if (!existing) throw notFound('رکورد شهریه/پرداخت یافت نشد.');

  if (data.receiptNo && data.receiptNo !== existing.receiptNo) {
    const dup = await prisma.payment.findUnique({
      where: { receiptNo: data.receiptNo },
      select: { id: true },
    });
    if (dup) throw conflict('شماره رسید تکراری است.');
  }

  const nextStatus = data.status ?? existing.status;
  const nextPaidAt = normalizePaidAtForStatus(
    nextStatus,
    data.paidAt !== undefined ? data.paidAt : existing.paidAt,
  );

  const updated = await prisma.payment.update({
    where: { id },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.amount !== undefined ? { amount: round2(data.amount) } : {}),
      ...(data.dueDate !== undefined ? { dueDate: toUtcDateOnly(data.dueDate) } : {}),
      status: nextStatus,
      paidAt: nextPaidAt,
      ...(data.method !== undefined ? { method: data.method } : {}),
      ...(data.receiptNo !== undefined ? { receiptNo: data.receiptNo } : {}),
      ...(data.academicYear !== undefined ? { academicYear: data.academicYear } : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
    },
    include: PAYMENT_INCLUDE,
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'Payment',
    entityId: id,
    metadata: { fields: Object.keys(data), status: nextStatus },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatPayment(updated);
}

export async function getFinanceSummary(query = {}) {
  const where = {};
  if (query.academicYear) where.academicYear = query.academicYear;
  if (query.classroomId) where.studentProfile = { classroomId: query.classroomId };

  const payments = await prisma.payment.findMany({
    where,
    select: {
      id: true,
      studentProfileId: true,
      amount: true,
      status: true,
      studentProfile: {
        select: {
          id: true,
          studentCode: true,
          user: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });

  let totalBilled = 0;
  let totalPaid = 0;
  let totalPending = 0;
  let totalOverdue = 0;
  let totalCancelled = 0;
  const counts = { PAID: 0, PENDING: 0, OVERDUE: 0, CANCELLED: 0 };
  const debtorMap = new Map();

  for (const p of payments) {
    const amount = Number(p.amount);
    counts[p.status] = (counts[p.status] ?? 0) + 1;

    if (p.status === 'CANCELLED') {
      totalCancelled += amount;
      continue;
    }

    totalBilled += amount;
    if (p.status === 'PAID') {
      totalPaid += amount;
    } else if (p.status === 'PENDING') {
      totalPending += amount;
    } else if (p.status === 'OVERDUE') {
      totalOverdue += amount;
    }

    if (p.status === 'PENDING' || p.status === 'OVERDUE') {
      const prev = debtorMap.get(p.studentProfileId) ?? {
        studentProfileId: p.studentProfileId,
        studentCode: p.studentProfile?.studentCode ?? '',
        fullName: p.studentProfile?.user
          ? `${p.studentProfile.user.firstName} ${p.studentProfile.user.lastName}`
          : '',
        outstandingBalance: 0,
      };
      prev.outstandingBalance = round2(prev.outstandingBalance + amount);
      debtorMap.set(p.studentProfileId, prev);
    }
  }

  const outstandingBalance = round2(totalPending + totalOverdue);
  const collectionRatePercent =
    totalBilled > 0 ? Math.round((totalPaid / totalBilled) * 1000) / 10 : 100;

  return {
    totalBilled: round2(totalBilled),
    totalPaid: round2(totalPaid),
    totalPending: round2(totalPending),
    totalOverdue: round2(totalOverdue),
    totalCancelled: round2(totalCancelled),
    outstandingBalance,
    collectionRatePercent,
    counts,
    studentsWithOutstandingBalance: [...debtorMap.values()].sort(
      (a, b) => b.outstandingBalance - a.outstandingBalance,
    ),
  };
}

/* ───────────────────────── K. Dashboard & Reports ───────────────────────── */

export async function getAdminDashboardOverview() {
  const todayUtc = toUtcDateOnly(new Date());

  const [
    totalStudents,
    activeStudents,
    totalTeachers,
    activeTeachers,
    totalClasses,
    totalSubjects,
    allAttendance,
    todayAbsentRecords,
    pendingHomeworkCount,
    pendingSubmissionsCount,
    financeOverview,
    recentActivities,
  ] = await Promise.all([
    prisma.studentProfile.count({ where: { user: { deletedAt: null } } }),
    prisma.studentProfile.count({
      where: { enrollmentStatus: 'ACTIVE', user: { deletedAt: null, isActive: true } },
    }),
    prisma.teacherProfile.count({ where: { user: { deletedAt: null } } }),
    prisma.teacherProfile.count({
      where: { status: 'ACTIVE', user: { deletedAt: null, isActive: true } },
    }),
    prisma.classroom.count(),
    prisma.subject.count(),
    prisma.attendance.findMany({ select: { status: true } }),
    prisma.attendance.findMany({
      where: { attendanceDate: todayUtc, status: 'ABSENT' },
      include: {
        studentProfile: {
          select: {
            id: true,
            studentCode: true,
            user: { select: { firstName: true, lastName: true } },
          },
        },
        classroom: { select: { id: true, name: true } },
      },
      take: 25,
    }),
    prisma.homework.count({ where: { dueDate: { gte: todayUtc } } }),
    prisma.homeworkSubmission.count({ where: { status: 'PENDING' } }),
    getFinanceSummary(),
    prisma.auditLog.findMany({
      include: {
        user: {
          select: { id: true, firstName: true, lastName: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 15,
    }),
  ]);

  const attendanceStats = computeAttendanceStats(allAttendance);

  return {
    totals: {
      students: totalStudents,
      activeStudents,
      teachers: totalTeachers,
      activeTeachers,
      classes: totalClasses,
      subjects: totalSubjects,
    },
    attendance: {
      attendanceRatePercent: attendanceStats.attendanceRate,
      stats: attendanceStats,
      todayAbsentCount: todayAbsentRecords.length,
      todayAbsentStudents: todayAbsentRecords.map((r) => ({
        attendanceId: r.id,
        studentProfileId: r.studentProfile.id,
        studentCode: r.studentProfile.studentCode,
        fullName: `${r.studentProfile.user.firstName} ${r.studentProfile.user.lastName}`,
        classroom: r.classroom,
        note: r.note,
      })),
    },
    homework: {
      activeAssignmentsCount: pendingHomeworkCount,
      pendingSubmissionsCount,
    },
    finance: {
      totalBilled: financeOverview.totalBilled,
      totalPaid: financeOverview.totalPaid,
      outstandingBalance: financeOverview.outstandingBalance,
      totalOverdue: financeOverview.totalOverdue,
      collectionRatePercent: financeOverview.collectionRatePercent,
    },
    recentActivities: recentActivities.map((log) => ({
      id: log.id,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      metadata: log.metadata,
      actor: log.user,
      createdAt: log.createdAt,
    })),
  };
}

/* ───────────────────────── L. School Settings ───────────────────────── */

export async function getSchoolSettings() {
  const settings = await prisma.schoolSettings.upsert({
    where: { key: 'default' },
    update: {},
    create: {
      key: 'default',
      name: 'دبیرستان نمونه دولتی البرز',
      academicYear: '1404-1405',
      phone: '021-66401234',
      address: 'تهران، خیابان انقلاب',
    },
  });
  return settings;
}

export async function updateSchoolSettings(data, context = {}) {
  const settings = await prisma.schoolSettings.upsert({
    where: { key: 'default' },
    update: data,
    create: {
      key: 'default',
      name: data.name ?? 'دبیرستان نمونه دولتی البرز',
      academicYear: data.academicYear ?? '1404-1405',
      phone: data.phone ?? '021-66401234',
      address: data.address ?? 'تهران، خیابان انقلاب',
      ...data,
    },
  });

  await recordAdminAudit({
    actorId: context.actorId,
    action: 'RESOURCE_UPDATED',
    entityType: 'SchoolSettings',
    entityId: settings.id,
    metadata: { fields: Object.keys(data) },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return settings;
}
