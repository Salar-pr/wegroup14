/**
 * Teacher module — Resource-level ownership & assignment policies.
 */
import { prisma } from '../../../config/database.js';
import { forbidden, notFound } from '../../../errors/AppError.js';
import {
  assertClassroomReadAccess,
  assertStudentReadAccess,
  assertTeacherTeaches,
} from '../../../policies/index.js';

export async function resolveTeacherContext(auth) {
  const profile = await prisma.teacherProfile.findUnique({
    where: { userId: auth.userId },
    include: {
      homeroomClasses: { select: { id: true } },
      assignments: { select: { classroomId: true, subjectId: true } },
    },
  });

  if (!profile) {
    throw notFound('پروفایل معلم برای این حساب کاربری یافت نشد.');
  }
  if (profile.status === 'INACTIVE') {
    throw forbidden('وضعیت کاری حساب معلم غیرفعال است.');
  }

  const assignedClassroomIds = new Set();
  for (const hc of profile.homeroomClasses) assignedClassroomIds.add(hc.id);
  for (const tc of profile.assignments) assignedClassroomIds.add(tc.classroomId);

  return {
    teacherProfileId: profile.id,
    status: profile.status,
    assignedClassroomIds: [...assignedClassroomIds],
    homeroomClassroomIds: profile.homeroomClasses.map((c) => c.id),
    teachingPairs: profile.assignments,
  };
}

export async function assertTeacherAssignedToClassroom(auth, classroomId) {
  await assertClassroomReadAccess(auth, classroomId);
  const ctx = await resolveTeacherContext(auth);
  if (!ctx.assignedClassroomIds.includes(classroomId)) {
    throw forbidden('شما به این کلاس دسترسی ندارید.');
  }
  return ctx;
}

export async function assertTeacherAssignedToClassSubject(auth, { classroomId, subjectId }) {
  await assertTeacherTeaches(auth, { classroomId, subjectId });

  const ctx = await resolveTeacherContext(auth);
  const exactMatch = ctx.teachingPairs.some(
    (pair) => pair.classroomId === classroomId && pair.subjectId === subjectId,
  );

  if (!exactMatch) {
    throw forbidden('شما برای تدریس این درس در این کلاس مجوز ندارید.');
  }
  return ctx;
}

export async function assertTeacherCanReadStudent(auth, studentProfileId) {
  await assertStudentReadAccess(auth, studentProfileId);
  const student = await prisma.studentProfile.findUnique({
    where: { id: studentProfileId },
    select: { id: true, classroomId: true },
  });
  if (!student) throw notFound('دانش‌آموز مورد نظر یافت نشد.');
  const ctx = await resolveTeacherContext(auth);
  if (!student.classroomId || !ctx.assignedClassroomIds.includes(student.classroomId)) {
    throw forbidden('شما به اطلاعات این دانش‌آموز دسترسی ندارید.');
  }
  return { ctx, student };
}

export async function assertTeacherCanEditAttendance(auth, attendanceId) {
  const record = await prisma.attendance.findUnique({
    where: { id: attendanceId },
    select: {
      id: true,
      classroomId: true,
      subjectId: true,
      recordedById: true,
    },
  });
  if (!record) throw notFound('رکورد حضور و غیاب یافت نشد.');

  const ctx = await resolveTeacherContext(auth);
  if (!ctx.assignedClassroomIds.includes(record.classroomId)) {
    throw forbidden('شما اجازه ویرایش حضور و غیاب کلاس غیرمرتبط را ندارید.');
  }

  if (record.subjectId) {
    const teachesSubject = ctx.teachingPairs.some(
      (p) => p.classroomId === record.classroomId && p.subjectId === record.subjectId,
    );
    const isHomeroom = ctx.homeroomClassroomIds.includes(record.classroomId);
    if (!teachesSubject && !isHomeroom) {
      throw forbidden('شما اجازه ویرایش حضور و غیاب درس معلم دیگر را ندارید.');
    }
  }

  return { ctx, record };
}

export async function assertTeacherCanEditGrade(auth, gradeId) {
  const grade = await prisma.grade.findUnique({
    where: { id: gradeId },
    select: {
      id: true,
      classroomId: true,
      subjectId: true,
      teacherProfileId: true,
      studentProfileId: true,
    },
  });
  if (!grade) throw notFound('نمره مورد نظر یافت نشد.');

  const ctx = await assertTeacherAssignedToClassSubject(auth, {
    classroomId: grade.classroomId,
    subjectId: grade.subjectId,
  });

  if (grade.teacherProfileId !== ctx.teacherProfileId) {
    throw forbidden('شما فقط مجاز به ویرایش نمراتی هستید که خودتان ثبت کرده‌اید.');
  }

  return { ctx, grade };
}

export async function assertTeacherOwnsHomework(auth, homeworkId) {
  const hw = await prisma.homework.findUnique({
    where: { id: homeworkId },
    select: {
      id: true,
      classroomId: true,
      subjectId: true,
      teacherProfileId: true,
      maxScore: true,
    },
  });
  if (!hw) throw notFound('تکلیف مورد نظر یافت نشد.');

  const ctx = await assertTeacherAssignedToClassSubject(auth, {
    classroomId: hw.classroomId,
    subjectId: hw.subjectId,
  });

  if (hw.teacherProfileId !== ctx.teacherProfileId) {
    throw forbidden('شما به مدیریت این تکلیف دسترسی ندارید.');
  }

  return { ctx, homework: hw };
}
