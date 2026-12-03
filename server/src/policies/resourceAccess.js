/**
 * Resource-level authorization policies (defence against IDOR).
 *
 * Role middleware answers "may this *role* call this route?".
 * These policies answer "may this *user* touch this *record*?" — and they are
 * the only correct way to protect student-scoped data:
 *
 *   MANAGER  → whole school.
 *   TEACHER  → only classrooms/subjects explicitly assigned to them.
 *   STUDENT  → only their own profile and records.
 *   PARENT   → only their linked children, read-only.
 *
 * Task 02 / Task 03 MUST call these helpers instead of trusting IDs from the URL.
 */
import { prisma } from '../config/database.js';
import { forbidden, notFound } from '../errors/AppError.js';
import { ROLES } from '../constants/roles.js';

/** @returns {Promise<string|null>} the student profile id of a STUDENT user */
export async function getStudentProfileIdByUserId(userId) {
  const profile = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  return profile?.id ?? null;
}

/** @returns {Promise<string|null>} the teacher profile id of a TEACHER user */
export async function getTeacherProfileIdByUserId(userId) {
  const profile = await prisma.teacherProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  return profile?.id ?? null;
}

/** @returns {Promise<string|null>} the parent profile id of a PARENT user */
export async function getParentProfileIdByUserId(userId) {
  const profile = await prisma.parentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  return profile?.id ?? null;
}

/** All student profile ids a parent is linked to (empty array when none). */
export async function getParentChildStudentIds(userId) {
  const parent = await prisma.parentProfile.findUnique({
    where: { userId },
    select: { id: true, children: { select: { studentProfileId: true } } },
  });
  if (!parent) return [];
  return parent.children.map((child) => child.studentProfileId);
}

/**
 * Resolves the student profile ids a user may read.
 * `null` means "no restriction" (manager).
 * @returns {Promise<string[]|null>}
 */
export async function readableStudentIds(auth) {
  if (!auth) throw forbidden();
  if (auth.role === ROLES.MANAGER) return null;
  if (auth.role === ROLES.STUDENT) {
    const id = await getStudentProfileIdByUserId(auth.userId);
    return id ? [id] : [];
  }
  if (auth.role === ROLES.PARENT) return getParentChildStudentIds(auth.userId);
  if (auth.role === ROLES.TEACHER) {
    const teacherProfileId = await getTeacherProfileIdByUserId(auth.userId);
    if (!teacherProfileId) return [];
    const students = await prisma.studentProfile.findMany({
      where: {
        classroom: {
          OR: [
            { homeroomTeacherId: teacherProfileId },
            { assignments: { some: { teacherProfileId } } },
          ],
        },
      },
      select: { id: true },
    });
    return students.map((student) => student.id);
  }
  return [];
}

/**
 * Throws 403 unless the user may read the given student profile.
 * Throws 404 when the student does not exist (existence hiding is not required
 * here because the ID came from an authenticated caller).
 */
export async function assertStudentReadAccess(auth, studentProfileId) {
  if (auth.role === ROLES.MANAGER) return true;
  const allowed = await readableStudentIds(auth);
  if (!allowed || !allowed.includes(studentProfileId)) {
    throw forbidden('شما به اطلاعات این دانش‌آموز دسترسی ندارید.');
  }
  return true;
}

/**
 * Write access to student records: MANAGER always, TEACHER only for their own
 * classrooms, STUDENT and PARENT never (parents are read-only by contract).
 */
export async function assertStudentWriteAccess(auth, studentProfileId) {
  if (auth.role === ROLES.MANAGER) return true;
  if (auth.role === ROLES.TEACHER) {
    const teacherProfileId = await getTeacherProfileIdByUserId(auth.userId);
    if (!teacherProfileId) throw forbidden('پروفایل معلم یافت نشد.');
    const student = await prisma.studentProfile.findUnique({
      where: { id: studentProfileId },
      select: { classroomId: true },
    });
    if (!student) throw notFound('دانش‌آموز یافت نشد.');
    if (!student.classroomId) throw forbidden('این دانش‌آموز به کلاسی تخصیص نیافته است.');
    const assignment = await prisma.teacherClass.findFirst({
      where: { teacherProfileId, classroomId: student.classroomId },
      select: { id: true },
    });
    const homeroom = await prisma.classroom.findFirst({
      where: { id: student.classroomId, homeroomTeacherId: teacherProfileId },
      select: { id: true },
    });
    if (!assignment && !homeroom) {
      throw forbidden('شما معلم این کلاس نیستید.');
    }
    return true;
  }
  throw forbidden('این نقش اجازه تغییر اطلاعات دانش‌آموز را ندارد.');
}

/**
 * Classroom access: MANAGER any, TEACHER assigned/homeroom, STUDENT own
 * classroom, PARENT classrooms of linked children. Read-only by design.
 */
export async function assertClassroomReadAccess(auth, classroomId) {
  if (auth.role === ROLES.MANAGER) return true;

  if (auth.role === ROLES.TEACHER) {
    const teacherProfileId = await getTeacherProfileIdByUserId(auth.userId);
    if (!teacherProfileId) throw forbidden('پروفایل معلم یافت نشد.');
    const found = await prisma.classroom.findFirst({
      where: {
        id: classroomId,
        OR: [
          { homeroomTeacherId: teacherProfileId },
          { assignments: { some: { teacherProfileId } } },
        ],
      },
      select: { id: true },
    });
    if (!found) throw forbidden('این کلاس به شما تخصیص نیافته است.');
    return true;
  }

  const allowedStudents = await readableStudentIds(auth);
  if (!allowedStudents || allowedStudents.length === 0) {
    throw forbidden('شما به این کلاس دسترسی ندارید.');
  }
  const found = await prisma.studentProfile.findFirst({
    where: { id: { in: allowedStudents }, classroomId },
    select: { id: true },
  });
  if (!found) throw forbidden('شما به این کلاس دسترسی ندارید.');
  return true;
}

/**
 * Ensures the teacher is allowed to write for (classroomId, subjectId).
 * @param {{ userId: string, role: string }} auth
 */
export async function assertTeacherTeaches(auth, { classroomId, subjectId }) {
  if (auth.role === ROLES.MANAGER) return true;
  if (auth.role !== ROLES.TEACHER) {
    throw forbidden('این عملیات فقط برای معلمان و مدیر مجاز است.');
  }
  const teacherProfileId = await getTeacherProfileIdByUserId(auth.userId);
  if (!teacherProfileId) throw forbidden('پروفایل معلم یافت نشد.');

  const assignment = await prisma.teacherClass.findFirst({
    where: { teacherProfileId, classroomId, ...(subjectId ? { subjectId } : {}) },
    select: { id: true },
  });
  const homeroom = await prisma.classroom.findFirst({
    where: { id: classroomId, homeroomTeacherId: teacherProfileId },
    select: { id: true },
  });
  if (!assignment && !homeroom) {
    throw forbidden('شما در این کلاس/درس تدریس نمی‌کنید.');
  }
  return true;
}

/** Self-or-manager guard for endpoints like GET /users/:id. */
export function assertSelfOrManager(auth, userId) {
  if (auth.role === ROLES.MANAGER) return true;
  if (auth.userId !== userId) throw forbidden('شما فقط به اطلاعات خودتان دسترسی دارید.');
  return true;
}
