import { describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../src/errors/AppError.js';
import {
  assertManagerAccountProtected,
  assertNotManagerRoleAssignment,
} from '../../src/modules/admin/policies/admin.policies.js';
import {
  createAnnouncementBodySchema,
  createGradeBodySchema,
  createHomeworkBodySchema,
  createStudentBodySchema,
  createUserBodySchema,
} from '../../src/modules/admin/validators/admin.validators.js';

describe('admin validators & single-manager policies (unit)', () => {
  it('blocks creating or promoting any user to MANAGER', () => {
    expect(() =>
      assertNotManagerRoleAssignment('MANAGER', { actorId: 'u1', targetUserId: 'u2' }),
    ).toThrow(ForbiddenError);

    expect(() =>
      assertNotManagerRoleAssignment('MANAGER', { actorId: 'u1', targetUserId: 'u1' }),
    ).toThrow(ForbiddenError);

    expect(() => assertNotManagerRoleAssignment('TEACHER', { actorId: 'u1' })).not.toThrow();
  });

  it('prevents deactivating or demoting the primary MANAGER account', () => {
    const manager = { id: 'mgr-1', role: 'MANAGER' };
    expect(() => assertManagerAccountProtected(manager, 'mgr-1', 'deactivate')).toThrow();
    expect(() => assertManagerAccountProtected(manager, 'mgr-1', 'changeRole')).toThrow();
  });

  it('validates 10-digit Iranian national IDs on user and student creation', () => {
    const invalidUser = createUserBodySchema.safeParse({
      nationalId: '12345',
      firstName: 'علی',
      lastName: 'رضایی',
      role: 'TEACHER',
    });
    expect(invalidUser.success).toBe(false);

    const validStudent = createStudentBodySchema.safeParse({
      nationalId: '0023456789',
      firstName: 'سارا',
      lastName: 'کریمی',
      studentCode: 'STU-9910',
      gradeLevel: 'پایه یازدهم',
    });
    expect(validStudent.success).toBe(true);
  });

  it('rejects grades exceeding maxScore or out of the Iranian 0..20 scale', () => {
    const overMax = createGradeBodySchema.safeParse({
      studentProfileId: '11111111-1111-4111-8111-111111111111',
      classroomId: '22222222-2222-4222-8222-222222222222',
      subjectId: '33333333-3333-4333-8333-333333333333',
      teacherProfileId: '44444444-4444-4444-8444-444444444444',
      title: 'کوییز اول',
      score: 18,
      maxScore: 15,
    });
    expect(overMax.success).toBe(false);

    const aboveTwenty = createGradeBodySchema.safeParse({
      studentProfileId: '11111111-1111-4111-8111-111111111111',
      classroomId: '22222222-2222-4222-8222-222222222222',
      subjectId: '33333333-3333-4333-8333-333333333333',
      teacherProfileId: '44444444-4444-4444-8444-444444444444',
      title: 'پایان‌ترم',
      score: 21,
      maxScore: 25,
    });
    expect(aboveTwenty.success).toBe(false);
  });

  it('rejects homework with dueDate earlier than assignedAt', () => {
    const parsed = createHomeworkBodySchema.safeParse({
      title: 'تمرین فصل ۲',
      description: 'حل سوالات ۱ تا ۱۰',
      classroomId: '22222222-2222-4222-8222-222222222222',
      subjectId: '33333333-3333-4333-8333-333333333333',
      teacherProfileId: '44444444-4444-4444-8444-444444444444',
      assignedAt: '2026-11-20',
      dueDate: '2026-11-10',
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects announcements with neither audiences nor classroomIds', () => {
    const parsed = createAnnouncementBodySchema.safeParse({
      title: 'اطلاعیه مهم',
      body: 'متن آزمایشی',
      audiences: [],
      classroomIds: [],
    });
    expect(parsed.success).toBe(false);
  });
});
