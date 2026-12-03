/**
 * Role-based access control + resource-level policies (IDOR defence).
 *
 * Guarantees verified here:
 *  • MANAGER sees everything, other roles are refused by role middleware.
 *  • A forged access token cannot escalate the role (role is re-read from the DB).
 *  • STUDENT only reaches their own student profile.
 *  • PARENT only reaches linked children, read-only.
 *  • TEACHER only reaches assigned classrooms/subjects.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  createFixtures,
  hasTestDatabase,
  migrateTestDatabase,
  prisma,
  resetDatabase,
} from '../helpers/db.js';
import { authenticate, requirePasswordChanged } from '../../src/middlewares/authenticate.js';
import { authorize } from '../../src/middlewares/authorize.js';
import { asyncHandler } from '../../src/utils/asyncHandler.js';
import { sendSuccess } from '../../src/utils/response.js';
import { signAccessToken } from '../../src/utils/tokens.js';
import {
  assertClassroomReadAccess,
  assertStudentReadAccess,
  assertStudentWriteAccess,
  assertTeacherTeaches,
  readableStudentIds,
} from '../../src/policies/index.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';

const describeDb = hasTestDatabase ? describe : describe.skip;

describeDb('role & resource authorization', () => {
  let fixtures;
  let app;

  const tokenFor = (user, role = user.role) => signAccessToken({ id: user.id, role });
  const authOf = (user) => ({ userId: user.id, role: user.role });

  beforeAll(async () => {
    migrateTestDatabase();
    await resetDatabase();
    fixtures = await createFixtures();

    // Passwords are national IDs on a fresh fixture set; clear the flag directly
    // so these tests focus on authorization, not on the password-change gate.
    await prisma.user.updateMany({ data: { mustChangePassword: false } });

    app = express();
    app.use(express.json());
    app.get(
      '/manager-only',
      authenticate,
      requirePasswordChanged,
      authorize('MANAGER'),
      asyncHandler(async (req, res) => sendSuccess(res, { role: req.auth.role })),
    );
    app.get(
      '/staff',
      authenticate,
      requirePasswordChanged,
      authorize(['MANAGER', 'TEACHER']),
      asyncHandler(async (req, res) => sendSuccess(res, { role: req.auth.role })),
    );
    app.use(errorHandler);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('allows the manager into manager-only routes', async () => {
    const response = await request(app)
      .get('/manager-only')
      .set('Authorization', `Bearer ${tokenFor(fixtures.manager)}`);
    expect(response.status).toBe(200);
  });

  it('refuses students, parents and teachers on manager-only routes', async () => {
    for (const user of [
      fixtures.studentUser,
      fixtures.parentUser,
      fixtures.teacherUser,
    ]) {
      const response = await request(app)
        .get('/manager-only')
        .set('Authorization', `Bearer ${tokenFor(user)}`);
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('lets teachers and managers into shared staff routes', async () => {
    for (const user of [fixtures.manager, fixtures.teacherUser]) {
      const response = await request(app)
        .get('/staff')
        .set('Authorization', `Bearer ${tokenFor(user)}`);
      expect(response.status).toBe(200);
    }
  });

  it('ignores a role forged into the JWT (no privilege escalation)', async () => {
    // The student's own id, but the token claims MANAGER.
    const forged = signAccessToken({ id: fixtures.studentUser.id, role: 'MANAGER' });
    const response = await request(app)
      .get('/manager-only')
      .set('Authorization', `Bearer ${forged}`);
    expect(response.status).toBe(403);
  });

  it('rejects tokens of deactivated accounts immediately', async () => {
    const deactivated = await prisma.user.create({
      data: {
        nationalId: '0090000001',
        firstName: 'غیرفعال',
        lastName: 'کاربر',
        role: 'TEACHER',
        passwordHash: '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv',
        mustChangePassword: false,
        isActive: false,
      },
    });
    const response = await request(app)
      .get('/staff')
      .set('Authorization', `Bearer ${tokenFor(deactivated)}`);
    expect(response.status).toBe(401);
    await prisma.user.delete({ where: { id: deactivated.id } });
  });

  /* ───────────── resource-level policies ───────────── */

  it('manager can read every student profile', async () => {
    const allowed = await readableStudentIds(authOf(fixtures.manager));
    expect(allowed).toBeNull(); // null = unrestricted
    await expect(
      assertStudentReadAccess(authOf(fixtures.manager), fixtures.otherStudent.id),
    ).resolves.toBe(true);
  });

  it('a student can read only their own profile', async () => {
    const allowed = await readableStudentIds(authOf(fixtures.studentUser));
    expect(allowed).toEqual([fixtures.student.id]);

    await expect(
      assertStudentReadAccess(authOf(fixtures.studentUser), fixtures.student.id),
    ).resolves.toBe(true);
    await expect(
      assertStudentReadAccess(authOf(fixtures.studentUser), fixtures.otherStudent.id),
    ).rejects.toThrowError(/دسترسی ندارید/);
  });

  it('a parent can read only linked children (read-only)', async () => {
    const allowed = await readableStudentIds(authOf(fixtures.parentUser));
    expect(allowed).toEqual([fixtures.student.id]);

    await expect(
      assertStudentReadAccess(authOf(fixtures.parentUser), fixtures.student.id),
    ).resolves.toBe(true);
    await expect(
      assertStudentReadAccess(authOf(fixtures.parentUser), fixtures.otherStudent.id),
    ).rejects.toThrowError(/دسترسی ندارید/);

    // Parents are read-only by contract.
    await expect(
      assertStudentWriteAccess(authOf(fixtures.parentUser), fixtures.student.id),
    ).rejects.toThrowError(/اجازه تغییر/);
  });

  it('an unrelated parent sees no students at all', async () => {
    const allowed = await readableStudentIds(authOf(fixtures.unrelatedParentUser));
    expect(allowed).toEqual([]);
    await expect(
      assertStudentReadAccess(authOf(fixtures.unrelatedParentUser), fixtures.student.id),
    ).rejects.toThrowError(/دسترسی ندارید/);
  });

  it('a teacher may write only for their assigned classroom', async () => {
    await expect(
      assertStudentWriteAccess(authOf(fixtures.teacherUser), fixtures.student.id),
    ).resolves.toBe(true);

    // Second student sits in another classroom → forbidden.
    await expect(
      assertStudentWriteAccess(authOf(fixtures.teacherUser), fixtures.otherStudent.id),
    ).rejects.toThrowError(/معلم این کلاس نیستید/);
  });

  it('a teacher may read only the classrooms they teach', async () => {
    await expect(
      assertClassroomReadAccess(authOf(fixtures.teacherUser), fixtures.classroom.id),
    ).resolves.toBe(true);
    await expect(
      assertClassroomReadAccess(authOf(fixtures.teacherUser), fixtures.otherClassroom.id),
    ).rejects.toThrowError(/تخصیص نیافته/);
  });

  it('a teacher may only grade the subjects they teach', async () => {
    await expect(
      assertTeacherTeaches(authOf(fixtures.teacherUser), {
        classroomId: fixtures.classroom.id,
        subjectId: fixtures.subject.id,
      }),
    ).resolves.toBe(true);

    await expect(
      assertTeacherTeaches(authOf(fixtures.otherTeacherUser), {
        classroomId: fixtures.classroom.id,
        subjectId: fixtures.subject.id,
      }),
    ).rejects.toThrowError(/تدریس نمی‌کنید/);
  });

  it('a student can read their own classroom but not another one', async () => {
    await expect(
      assertClassroomReadAccess(authOf(fixtures.studentUser), fixtures.classroom.id),
    ).resolves.toBe(true);
    await expect(
      assertClassroomReadAccess(authOf(fixtures.studentUser), fixtures.otherClassroom.id),
    ).rejects.toThrowError(/دسترسی ندارید/);
  });
});
