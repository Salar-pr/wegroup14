/**
 * Teacher module — Zod validation schemas.
 */
import { z } from 'zod';
import { paginationSchema } from '../../../utils/pagination.js';

const uuidSchema = z.string().uuid('شناسه نامعتبر است.');

const isoDateInput = z
  .union([
    z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'فرمت تاریخ باید YYYY-MM-DD باشد.'),
    z.coerce.date(),
  ])
  .transform((val) => {
    if (typeof val === 'string') {
      return new Date(`${val.slice(0, 10)}T00:00:00.000Z`);
    }
    return new Date(`${val.toISOString().slice(0, 10)}T00:00:00.000Z`);
  });

export const idParamSchema = z.object({
  id: uuidSchema,
});

export const homeworkSubmissionParamsSchema = z.object({
  id: uuidSchema,
  submissionId: uuidSchema,
});

export const listTeacherStudentsQuerySchema = paginationSchema.extend({
  classroomId: uuidSchema.optional(),
  search: z.string().trim().max(120).optional(),
});

/* ───────────────────────── Attendance ───────────────────────── */

export const listTeacherAttendanceQuerySchema = paginationSchema.extend({
  classroomId: uuidSchema.optional(),
  studentProfileId: uuidSchema.optional(),
  status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']).optional(),
  date: isoDateInput.optional(),
  from: isoDateInput.optional(),
  to: isoDateInput.optional(),
});

export const recordTeacherAttendanceBodySchema = z.union([
  z.object({
    classroomId: uuidSchema,
    subjectId: uuidSchema.nullable().optional(),
    attendanceDate: isoDateInput,
    mode: z.enum(['strict', 'upsert']).default('strict'),
    records: z
      .array(
        z.object({
          studentProfileId: uuidSchema,
          status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']),
          note: z.string().trim().max(300).nullable().optional(),
        }),
      )
      .min(1, 'لیست حضور و غیاب نباید خالی باشد.'),
  }),
  z.object({
    studentProfileId: uuidSchema,
    classroomId: uuidSchema,
    subjectId: uuidSchema.nullable().optional(),
    attendanceDate: isoDateInput,
    status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']),
    note: z.string().trim().max(300).nullable().optional(),
    mode: z.enum(['strict', 'upsert']).default('strict'),
  }),
]);

export const updateTeacherAttendanceBodySchema = z
  .object({
    status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']).optional(),
    note: z.string().trim().max(300).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی ارسال کنید.',
  });

/* ───────────────────────── Grades ───────────────────────── */

export const listTeacherGradesQuerySchema = paginationSchema.extend({
  classroomId: uuidSchema.optional(),
  subjectId: uuidSchema.optional(),
  studentProfileId: uuidSchema.optional(),
  type: z.enum(['QUIZ', 'MIDTERM', 'FINAL', 'PROJECT', 'ORAL', 'PARTICIPATION']).optional(),
});

export const createTeacherGradeBodySchema = z
  .object({
    studentProfileId: uuidSchema,
    classroomId: uuidSchema,
    subjectId: uuidSchema,
    title: z.string().trim().min(1, 'عنوان ارزشیابی الزامی است.').max(120),
    type: z
      .enum(['QUIZ', 'MIDTERM', 'FINAL', 'PROJECT', 'ORAL', 'PARTICIPATION'])
      .default('QUIZ'),
    score: z.coerce.number().min(0, 'نمره نمی‌تواند منفی باشد.').max(20, 'حداکثر نمره ۲۰ است.'),
    maxScore: z.coerce.number().gt(0).max(20).default(20),
    coefficient: z.coerce.number().int().min(1).max(10).default(1),
    recordedAt: isoDateInput.optional(),
  })
  .refine((data) => data.score <= data.maxScore, {
    message: 'نمره کسب‌شده نمی‌تواند بیشتر از سقف نمره (maxScore) باشد.',
    path: ['score'],
  });

export const updateTeacherGradeBodySchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    type: z.enum(['QUIZ', 'MIDTERM', 'FINAL', 'PROJECT', 'ORAL', 'PARTICIPATION']).optional(),
    score: z.coerce.number().min(0).max(20).optional(),
    maxScore: z.coerce.number().gt(0).max(20).optional(),
    coefficient: z.coerce.number().int().min(1).max(10).optional(),
    recordedAt: isoDateInput.optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی نمره ارسال کنید.',
  });

/* ───────────────────────── Homework ───────────────────────── */

export const listTeacherHomeworkQuerySchema = paginationSchema.extend({
  classroomId: uuidSchema.optional(),
  subjectId: uuidSchema.optional(),
});

export const createTeacherHomeworkBodySchema = z
  .object({
    title: z.string().trim().min(1, 'عنوان تکلیف الزامی است.').max(160),
    description: z.string().trim().min(1, 'توضیحات تکلیف الزامی است.').max(10_000),
    classroomId: uuidSchema,
    subjectId: uuidSchema,
    assignedAt: isoDateInput.optional(),
    dueDate: isoDateInput,
    maxScore: z.coerce.number().gt(0).max(20).default(20),
  })
  .refine(
    (data) => {
      if (!data.assignedAt) return true;
      return data.dueDate.getTime() >= data.assignedAt.getTime();
    },
    {
      message: 'مهلت تحویل نمی‌تواند قبل از تاریخ ثبت تکلیف باشد.',
      path: ['dueDate'],
    },
  );

export const updateTeacherHomeworkBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().min(1).max(10_000).optional(),
    dueDate: isoDateInput.optional(),
    maxScore: z.coerce.number().gt(0).max(20).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی تکلیف ارسال کنید.',
  });

export const gradeTeacherSubmissionBodySchema = z
  .object({
    status: z.enum(['PENDING', 'SUBMITTED', 'LATE', 'GRADED']).optional(),
    score: z.coerce.number().min(0).max(20).nullable().optional(),
    feedback: z.string().trim().max(500).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل نمره، بازخورد یا وضعیت تحویل را ارسال کنید.',
  });

/* ───────────────────────── Announcements ───────────────────────── */

export const createTeacherAnnouncementBodySchema = z.object({
  title: z.string().trim().min(1, 'عنوان اطلاعیه الزامی است.').max(160),
  body: z.string().trim().min(1, 'متن اطلاعیه الزامی است.').max(20_000),
  priority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']).default('NORMAL'),
  classroomIds: z.array(uuidSchema).min(1, 'حداقل یک کلاس از کلاس‌های خود را انتخاب کنید.'),
  includeParents: z.boolean().default(false),
  expiresAt: z.coerce.date().nullable().optional(),
});
