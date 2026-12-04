/** Shared database helpers for integration tests. */
import { execFileSync } from 'node:child_process';
import { prisma } from '../../src/config/database.js';
import { hashPassword } from '../../src/utils/password.js';

export const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);

/** Applies migrations to the (empty) test database. */
export function migrateTestDatabase() {
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
  });
}

/** Empties every table (order matters because of FKs). */
export async function resetDatabase() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "audit_logs", "refresh_tokens", "messages", "announcement_classrooms",
      "announcement_audiences", "announcements", "payments", "homework_submissions",
      "homework", "attendance", "grades", "schedules", "teacher_classes",
      "parent_students", "student_profiles", "parent_profiles", "teacher_profiles",
      "classrooms", "subjects", "school_settings", "users"
    RESTART IDENTITY CASCADE;
  `);
}

/**
 * Minimal deterministic fixtures.
 * Every password equals the national ID, as required by the spec.
 */
export async function createFixtures() {
  const makeUser = async ({ nationalId, firstName, lastName, role }) =>
    prisma.user.create({
      data: {
        nationalId,
        firstName,
        lastName,
        role,
        passwordHash: await hashPassword(nationalId),
        mustChangePassword: true,
      },
    });

  const manager = await makeUser({
    nationalId: '0010000001',
    firstName: 'مسعود',
    lastName: 'امیری',
    role: 'MANAGER',
  });
  const teacherUser = await makeUser({
    nationalId: '0020000001',
    firstName: 'مریم',
    lastName: 'رضایی',
    role: 'TEACHER',
  });
  const otherTeacherUser = await makeUser({
    nationalId: '0020000002',
    firstName: 'علی',
    lastName: 'کاظمی',
    role: 'TEACHER',
  });
  const studentUser = await makeUser({
    nationalId: '0030000001',
    firstName: 'سارا',
    lastName: 'محمدی',
    role: 'STUDENT',
  });
  const otherStudentUser = await makeUser({
    nationalId: '0030000002',
    firstName: 'امیر',
    lastName: 'حسینی',
    role: 'STUDENT',
  });
  const parentUser = await makeUser({
    nationalId: '0040000001',
    firstName: 'حسین',
    lastName: 'محمدی',
    role: 'PARENT',
  });
  const unrelatedParentUser = await makeUser({
    nationalId: '0040000002',
    firstName: 'منیره',
    lastName: 'کریمی',
    role: 'PARENT',
  });

  const classroom = await prisma.classroom.create({
    data: {
      name: 'دهم ریاضی - الف',
      academicYear: '۱۴۰۴-۱۴۰۵',
      gradeLevel: 'دهم',
      fieldOfStudy: 'ریاضی',
      capacity: 30,
    },
  });
  const otherClassroom = await prisma.classroom.create({
    data: {
      name: 'یازدهم تجربی - الف',
      academicYear: '۱۴۰۴-۱۴۰۵',
      gradeLevel: 'یازدهم',
      fieldOfStudy: 'تجربی',
      capacity: 25,
    },
  });

  const subject = await prisma.subject.create({
    data: { name: 'ریاضی', code: 'MATH-1', weeklyHours: 4 },
  });

  const teacher = await prisma.teacherProfile.create({
    data: {
      userId: teacherUser.id,
      employeeCode: 'T-001',
      specialty: 'ریاضی',
      hiredAt: new Date('2022-09-01T00:00:00.000Z'),
    },
  });
  await prisma.teacherProfile.create({
    data: {
      userId: otherTeacherUser.id,
      employeeCode: 'T-002',
      specialty: 'فیزیک',
      hiredAt: new Date('2022-09-01T00:00:00.000Z'),
    },
  });
  await prisma.teacherClass.create({
    data: { teacherProfileId: teacher.id, classroomId: classroom.id, subjectId: subject.id },
  });

  const student = await prisma.studentProfile.create({
    data: {
      userId: studentUser.id,
      studentCode: 'S-001',
      classroomId: classroom.id,
      gradeLevel: 'دهم',
      fieldOfStudy: 'ریاضی',
      enrolledAt: new Date('2025-09-23T00:00:00.000Z'),
    },
  });
  const otherStudent = await prisma.studentProfile.create({
    data: {
      userId: otherStudentUser.id,
      studentCode: 'S-002',
      classroomId: otherClassroom.id,
      gradeLevel: 'یازدهم',
      fieldOfStudy: 'تجربی',
      enrolledAt: new Date('2025-09-23T00:00:00.000Z'),
    },
  });

  const parent = await prisma.parentProfile.create({ data: { userId: parentUser.id } });
  await prisma.parentProfile.create({ data: { userId: unrelatedParentUser.id } });
  await prisma.parentStudent.create({
    data: {
      parentProfileId: parent.id,
      studentProfileId: student.id,
      relation: 'FATHER',
      isPrimary: true,
    },
  });

  return {
    manager,
    teacherUser,
    otherTeacherUser,
    studentUser,
    otherStudentUser,
    parentUser,
    unrelatedParentUser,
    classroom,
    otherClassroom,
    subject,
    teacher,
    student,
    otherStudent,
  };
}

export { prisma };
