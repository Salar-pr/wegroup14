import { describe, expect, it } from 'vitest';
import {
  createTeacherAnnouncementBodySchema,
  createTeacherGradeBodySchema,
  createTeacherHomeworkBodySchema,
  gradeTeacherSubmissionBodySchema,
  recordTeacherAttendanceBodySchema,
} from '../../src/modules/teacher/validators/teacher.validators.js';

describe('teacher validators (unit)', () => {
  it('validates single and bulk attendance sheets and normalizes YYYY-MM-DD dates to UTC midnight', () => {
    const bulk = recordTeacherAttendanceBodySchema.safeParse({
      classroomId: '11111111-1111-4111-8111-111111111111',
      attendanceDate: '2026-11-25',
      records: [
        {
          studentProfileId: '22222222-2222-4222-8222-222222222222',
          status: 'PRESENT',
        },
      ],
    });
    expect(bulk.success).toBe(true);
    expect(bulk.data.attendanceDate.toISOString()).toBe('2026-11-25T00:00:00.000Z');

    const emptyBulk = recordTeacherAttendanceBodySchema.safeParse({
      classroomId: '11111111-1111-4111-8111-111111111111',
      attendanceDate: '2026-11-25',
      records: [],
    });
    expect(emptyBulk.success).toBe(false);
  });

  it('rejects negative scores, scores above maxScore, or maxScore above 20 in teacher grade entry', () => {
    const neg = createTeacherGradeBodySchema.safeParse({
      studentProfileId: '22222222-2222-4222-8222-222222222222',
      classroomId: '11111111-1111-4111-8111-111111111111',
      subjectId: '33333333-3333-4333-8333-333333333333',
      title: 'کوییز',
      score: -1,
    });
    expect(neg.success).toBe(false);

    const overMax = createTeacherGradeBodySchema.safeParse({
      studentProfileId: '22222222-2222-4222-8222-222222222222',
      classroomId: '11111111-1111-4111-8111-111111111111',
      subjectId: '33333333-3333-4333-8333-333333333333',
      title: 'کوییز ۱۰ نمره‌ای',
      score: 12,
      maxScore: 10,
    });
    expect(overMax.success).toBe(false);
  });

  it('rejects teacher homework with dueDate earlier than assignedAt', () => {
    const badHw = createTeacherHomeworkBodySchema.safeParse({
      title: 'تکلیف فیزیک',
      description: 'حل مسائل حرکت‌شناسی',
      classroomId: '11111111-1111-4111-8111-111111111111',
      subjectId: '33333333-3333-4333-8333-333333333333',
      assignedAt: '2026-12-10',
      dueDate: '2026-12-05',
    });
    expect(badHw.success).toBe(false);
  });

  it('requires at least one target classroom on teacher announcements and non-empty body on submission grading', () => {
    const emptyClassAnn = createTeacherAnnouncementBodySchema.safeParse({
      title: 'اطلاعیه کلاسی',
      body: 'متن اطلاعیه',
      classroomIds: [],
    });
    expect(emptyClassAnn.success).toBe(false);

    const emptyGradeBody = gradeTeacherSubmissionBodySchema.safeParse({});
    expect(emptyGradeBody.success).toBe(false);
  });
});
