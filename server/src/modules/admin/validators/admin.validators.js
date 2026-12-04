/**
 * Admin module — Zod validation schemas.
 *
 * All request bodies, query parameters, and URL route parameters are strictly
 * validated before reaching controllers/services.
 */
import { z } from 'zod';
import { paginationSchema } from '../../../utils/pagination.js';

/* ───────────────────────── Shared primitives ───────────────────────── */

export const uuidSchema = z.string().uuid('شناسه نامعتبر است.');

export const idParamSchema = z.object({
  id: uuidSchema,
});

export const nationalIdSchema = z
  .string({ required_error: 'شناسه ملی الزامی است.' })
  .trim()
  .regex(/^[0-9]{10}$/, 'شناسه ملی باید دقیقاً ۱۰ رقم باشد.');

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

const optionalBooleanQuery = z
  .enum(['true', 'false'])
  .transform((val) => val === 'true')
  .optional();

/* ───────────────────────── A. User Management ───────────────────────── */

export const listUsersQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(120).optional(),
  role: z.enum(['MANAGER', 'TEACHER', 'STUDENT', 'PARENT']).optional(),
  isActive: optionalBooleanQuery,
});

export const createUserBodySchema = z.object({
  nationalId: nationalIdSchema,
  firstName: z.string().trim().min(1, 'نام الزامی است.').max(60),
  lastName: z.string().trim().min(1, 'نام خانوادگی الزامی است.').max(60),
  email: z.string().trim().email('ایمیل نامعتبر است.').max(120).nullable().optional(),
  phone: z.string().trim().min(7).max(20).nullable().optional(),
  // Role schema accepts all enum values so service layer can explicitly enforce
  // the single-manager / no-manager-creation rule with 403/409 + audit log.
  role: z.enum(['MANAGER', 'TEACHER', 'STUDENT', 'PARENT']),
  initialPassword: z.string().min(8).max(72).optional(),
  // Optional role-specific profile payloads when creating via /users
  studentCode: z.string().trim().min(1).max(20).optional(),
  gradeLevel: z.string().trim().min(1).max(30).optional(),
  employeeCode: z.string().trim().min(1).max(20).optional(),
  specialty: z.string().trim().max(120).optional(),
  occupation: z.string().trim().max(120).optional(),
});

export const updateUserBodySchema = z
  .object({
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().min(1).max(60).optional(),
    email: z.string().trim().email('ایمیل نامعتبر است.').max(120).nullable().optional(),
    phone: z.string().trim().min(7).max(20).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی ارسال کنید.',
  });

export const changeUserRoleBodySchema = z.object({
  role: z.enum(['MANAGER', 'TEACHER', 'STUDENT', 'PARENT']),
  studentCode: z.string().trim().min(1).max(20).optional(),
  gradeLevel: z.string().trim().min(1).max(30).optional(),
  employeeCode: z.string().trim().min(1).max(20).optional(),
});

export const resetPasswordBodySchema = z.object({
  newPassword: z.string().min(8).max(72).optional(),
});

/* ───────────────────────── B. Student Management ───────────────────────── */

export const listStudentsQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(120).optional(),
  classroomId: uuidSchema.optional(),
  gradeLevel: z.string().trim().max(30).optional(),
  enrollmentStatus: z.enum(['ACTIVE', 'SUSPENDED', 'GRADUATED', 'WITHDRAWN']).optional(),
  isActive: optionalBooleanQuery,
});

export const createStudentBodySchema = z.object({
  nationalId: nationalIdSchema,
  firstName: z.string().trim().min(1, 'نام الزامی است.').max(60),
  lastName: z.string().trim().min(1, 'نام خانوادگی الزامی است.').max(60),
  email: z.string().trim().email().max(120).nullable().optional(),
  phone: z.string().trim().min(7).max(20).nullable().optional(),
  studentCode: z.string().trim().min(1, 'کد دانش‌آموزی الزامی است.').max(20),
  classroomId: uuidSchema.nullable().optional(),
  gradeLevel: z.string().trim().min(1, 'پایه تحصیلی الزامی است.').max(30),
  fieldOfStudy: z.string().trim().max(60).nullable().optional(),
  guardianName: z.string().trim().max(120).nullable().optional(),
  guardianPhone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  gpa: z.coerce.number().min(0).max(20).nullable().optional(),
  enrolledAt: isoDateInput.optional(),
});

export const updateStudentBodySchema = z
  .object({
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().min(1).max(60).optional(),
    email: z.string().trim().email().max(120).nullable().optional(),
    phone: z.string().trim().min(7).max(20).nullable().optional(),
    studentCode: z.string().trim().min(1).max(20).optional(),
    classroomId: uuidSchema.nullable().optional(),
    gradeLevel: z.string().trim().min(1).max(30).optional(),
    fieldOfStudy: z.string().trim().max(60).nullable().optional(),
    guardianName: z.string().trim().max(120).nullable().optional(),
    guardianPhone: z.string().trim().max(20).nullable().optional(),
    address: z.string().trim().max(300).nullable().optional(),
    enrollmentStatus: z.enum(['ACTIVE', 'SUSPENDED', 'GRADUATED', 'WITHDRAWN']).optional(),
    gpa: z.coerce.number().min(0).max(20).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی ارسال کنید.',
  });

export const assignStudentClassBodySchema = z.object({
  classroomId: uuidSchema.nullable(),
});

export const assignStudentParentBodySchema = z
  .object({
    parentProfileId: uuidSchema.optional(),
    parentNationalId: nationalIdSchema.optional(),
    parentFirstName: z.string().trim().min(1).max(60).optional(),
    parentLastName: z.string().trim().min(1).max(60).optional(),
    parentPhone: z.string().trim().min(7).max(20).optional(),
    parentEmail: z.string().trim().email().max(120).optional(),
    occupation: z.string().trim().max(120).optional(),
    address: z.string().trim().max(300).optional(),
    relation: z.enum(['FATHER', 'MOTHER', 'GUARDIAN']).default('GUARDIAN'),
    isPrimary: z.boolean().default(false),
  })
  .refine(
    (data) =>
      Boolean(data.parentProfileId) ||
      Boolean(data.parentNationalId && data.parentFirstName && data.parentLastName),
    {
      message:
        'یا شناسه پروفایل ولی (parentProfileId) را ارسال کنید یا مشخصات کامل ولی جدید (parentNationalId, parentFirstName, parentLastName).',
    },
  );

export const studentParentParamsSchema = z.object({
  id: uuidSchema,
  parentProfileId: uuidSchema,
});

/* ───────────────────────── C. Teacher Management ───────────────────────── */

export const listTeachersQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(120).optional(),
  status: z.enum(['ACTIVE', 'ON_LEAVE', 'INACTIVE']).optional(),
  subjectId: uuidSchema.optional(),
  classroomId: uuidSchema.optional(),
});

export const createTeacherBodySchema = z.object({
  nationalId: nationalIdSchema,
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(120).nullable().optional(),
  phone: z.string().trim().min(7).max(20).nullable().optional(),
  employeeCode: z.string().trim().min(1, 'کد پرسنلی الزامی است.').max(20),
  specialty: z.string().trim().max(120).nullable().optional(),
  status: z.enum(['ACTIVE', 'ON_LEAVE', 'INACTIVE']).default('ACTIVE'),
  hiredAt: isoDateInput.optional(),
});

export const updateTeacherBodySchema = z
  .object({
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().min(1).max(60).optional(),
    email: z.string().trim().email().max(120).nullable().optional(),
    phone: z.string().trim().min(7).max(20).nullable().optional(),
    employeeCode: z.string().trim().min(1).max(20).optional(),
    specialty: z.string().trim().max(120).nullable().optional(),
    status: z.enum(['ACTIVE', 'ON_LEAVE', 'INACTIVE']).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی ارسال کنید.',
  });

export const assignTeacherClassSubjectBodySchema = z.object({
  classroomId: uuidSchema,
  subjectId: uuidSchema,
});

export const assignTeacherSubjectsBulkBodySchema = z.object({
  classroomId: uuidSchema,
  subjectIds: z.array(uuidSchema).min(1, 'حداقل یک درس باید انتخاب شود.'),
});

export const teacherAssignmentParamsSchema = z.object({
  id: uuidSchema,
  assignmentId: uuidSchema,
});

/* ───────────────────────── D. Class Management ───────────────────────── */

export const listClassesQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(120).optional(),
  gradeLevel: z.string().trim().max(30).optional(),
  academicYear: z.string().trim().max(20).optional(),
});

export const createClassBodySchema = z.object({
  name: z.string().trim().min(1, 'نام کلاس الزامی است.').max(80),
  academicYear: z.string().trim().min(4, 'سال تحصیلی الزامی است.').max(20),
  gradeLevel: z.string().trim().min(1, 'پایه تحصیلی الزامی است.').max(30),
  fieldOfStudy: z.string().trim().max(60).nullable().optional(),
  capacity: z.coerce.number().int().min(1, 'ظرفیت کلاس باید بزرگ‌تر از صفر باشد.').max(500).default(30),
  homeroomTeacherId: uuidSchema.nullable().optional(),
  room: z.string().trim().max(40).nullable().optional(),
});

export const updateClassBodySchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    academicYear: z.string().trim().min(4).max(20).optional(),
    gradeLevel: z.string().trim().min(1).max(30).optional(),
    fieldOfStudy: z.string().trim().max(60).nullable().optional(),
    capacity: z.coerce.number().int().min(1).max(500).optional(),
    homeroomTeacherId: uuidSchema.nullable().optional(),
    room: z.string().trim().max(40).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی ارسال کنید.',
  });

export const assignClassStudentsBodySchema = z.object({
  studentProfileIds: z.array(uuidSchema).min(1, 'حداقل یک دانش‌آموز ارسال کنید.'),
});

export const assignClassTeacherBodySchema = z.object({
  teacherProfileId: uuidSchema,
  subjectId: uuidSchema,
});

export const upsertScheduleSlotBodySchema = z.object({
  subjectId: uuidSchema,
  teacherProfileId: uuidSchema,
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  period: z.coerce.number().int().min(1).max(12),
  startsAt: z
    .string()
    .regex(/^\d{2}:\d{2}$/, 'فرمت ساعت باید HH:MM باشد.')
    .nullable()
    .optional(),
  endsAt: z
    .string()
    .regex(/^\d{2}:\d{2}$/, 'فرمت ساعت باید HH:MM باشد.')
    .nullable()
    .optional(),
  room: z.string().trim().max(40).nullable().optional(),
});

/* ───────────────────────── E. Subject Management ───────────────────────── */

export const listSubjectsQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(80).optional(),
});

export const createSubjectBodySchema = z.object({
  name: z.string().trim().min(1, 'نام درس الزامی است.').max(80),
  code: z.string().trim().min(1, 'کد درس الزامی است.').max(20),
  weeklyHours: z.coerce.number().int().min(1).max(40).default(2),
});

export const updateSubjectBodySchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    code: z.string().trim().min(1).max(20).optional(),
    weeklyHours: z.coerce.number().int().min(1).max(40).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی ارسال کنید.',
  });

export const assignSubjectBodySchema = z.object({
  teacherProfileId: uuidSchema,
  classroomId: uuidSchema,
});

/* ───────────────────────── F. Attendance Management ───────────────────────── */

export const listAttendanceQuerySchema = paginationSchema.extend({
  classroomId: uuidSchema.optional(),
  studentProfileId: uuidSchema.optional(),
  status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']).optional(),
  date: isoDateInput.optional(),
  from: isoDateInput.optional(),
  to: isoDateInput.optional(),
});

export const attendanceStatsQuerySchema = z.object({
  classroomId: uuidSchema.optional(),
  from: isoDateInput.optional(),
  to: isoDateInput.optional(),
});

const singleAttendanceRecordSchema = z.object({
  studentProfileId: uuidSchema,
  classroomId: uuidSchema.optional(),
  subjectId: uuidSchema.nullable().optional(),
  attendanceDate: isoDateInput.optional(),
  status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']),
  note: z.string().trim().max(300).nullable().optional(),
});

export const recordAttendanceBodySchema = z.union([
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
  singleAttendanceRecordSchema.extend({
    classroomId: uuidSchema,
    attendanceDate: isoDateInput,
    mode: z.enum(['strict', 'upsert']).default('strict'),
  }),
]);

export const updateAttendanceBodySchema = z
  .object({
    status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']).optional(),
    note: z.string().trim().max(300).nullable().optional(),
    subjectId: uuidSchema.nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی ارسال کنید.',
  });

/* ───────────────────────── G. Grades Management ───────────────────────── */

export const listGradesQuerySchema = paginationSchema.extend({
  classroomId: uuidSchema.optional(),
  subjectId: uuidSchema.optional(),
  studentProfileId: uuidSchema.optional(),
  teacherProfileId: uuidSchema.optional(),
  type: z.enum(['QUIZ', 'MIDTERM', 'FINAL', 'PROJECT', 'ORAL', 'PARTICIPATION']).optional(),
});

export const gradeSummaryQuerySchema = z.object({
  classroomId: uuidSchema.optional(),
  subjectId: uuidSchema.optional(),
  studentProfileId: uuidSchema.optional(),
});

export const createGradeBodySchema = z
  .object({
    studentProfileId: uuidSchema,
    classroomId: uuidSchema,
    subjectId: uuidSchema,
    teacherProfileId: uuidSchema,
    title: z.string().trim().min(1, 'عنوان ارزشیابی الزامی است.').max(120),
    type: z
      .enum(['QUIZ', 'MIDTERM', 'FINAL', 'PROJECT', 'ORAL', 'PARTICIPATION'])
      .default('QUIZ'),
    score: z.coerce.number().min(0, 'نمره نمی‌تواند منفی باشد.').max(20, 'نمره حداکثر ۲۰ است.'),
    maxScore: z.coerce
      .number()
      .gt(0, 'حداکثر نمره باید بزرگ‌تر از صفر باشد.')
      .max(20, 'حداکثر نمره در مقیاس ایران ۲۰ است.')
      .default(20),
    coefficient: z.coerce.number().int().min(1).max(10).default(1),
    recordedAt: isoDateInput.optional(),
  })
  .refine((data) => data.score <= data.maxScore, {
    message: 'نمره کسب‌شده نمی‌تواند بیشتر از سقف نمره (maxScore) باشد.',
    path: ['score'],
  });

export const updateGradeBodySchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    type: z.enum(['QUIZ', 'MIDTERM', 'FINAL', 'PROJECT', 'ORAL', 'PARTICIPATION']).optional(),
    score: z.coerce.number().min(0).max(20).optional(),
    maxScore: z.coerce.number().gt(0).max(20).optional(),
    coefficient: z.coerce.number().int().min(1).max(10).optional(),
    recordedAt: isoDateInput.optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی ارسال کنید.',
  });

/* ───────────────────────── H. Homework Management ───────────────────────── */

export const listHomeworkQuerySchema = paginationSchema.extend({
  classroomId: uuidSchema.optional(),
  subjectId: uuidSchema.optional(),
  teacherProfileId: uuidSchema.optional(),
});

export const createHomeworkBodySchema = z
  .object({
    title: z.string().trim().min(1, 'عنوان تکلیف الزامی است.').max(160),
    description: z.string().trim().min(1, 'توضیحات تکلیف الزامی است.').max(10_000),
    classroomId: uuidSchema,
    subjectId: uuidSchema,
    teacherProfileId: uuidSchema,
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
      message: 'مهلت تحویل (dueDate) نمی‌تواند قبل از تاریخ تعریف تکلیف (assignedAt) باشد.',
      path: ['dueDate'],
    },
  );

export const updateHomeworkBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().min(1).max(10_000).optional(),
    classroomId: uuidSchema.optional(),
    dueDate: isoDateInput.optional(),
    maxScore: z.coerce.number().gt(0).max(20).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی ارسال کنید.',
  });

export const homeworkSubmissionParamsSchema = z.object({
  id: uuidSchema,
  submissionId: uuidSchema,
});

export const updateSubmissionBodySchema = z
  .object({
    status: z.enum(['PENDING', 'SUBMITTED', 'LATE', 'GRADED']).optional(),
    score: z.coerce.number().min(0).max(20).nullable().optional(),
    feedback: z.string().trim().max(500).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی تحویل تکلیف ارسال کنید.',
  });

/* ───────────────────────── I. Announcements ───────────────────────── */

export const listAnnouncementsQuerySchema = paginationSchema.extend({
  audience: z.enum(['ALL', 'MANAGERS', 'TEACHERS', 'STUDENTS', 'PARENTS']).optional(),
  classroomId: uuidSchema.optional(),
  priority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']).optional(),
  includeArchived: optionalBooleanQuery,
});

export const createAnnouncementBodySchema = z
  .object({
    title: z.string().trim().min(1, 'عنوان اطلاعیه الزامی است.').max(160),
    body: z.string().trim().min(1, 'متن اطلاعیه الزامی است.').max(20_000),
    priority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']).default('NORMAL'),
    isPinned: z.boolean().default(false),
    audiences: z
      .array(z.enum(['ALL', 'MANAGERS', 'TEACHERS', 'STUDENTS', 'PARENTS']))
      .default([]),
    classroomIds: z.array(uuidSchema).default([]),
    publishedAt: z.coerce.date().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
  })
  .refine((data) => data.audiences.length > 0 || data.classroomIds.length > 0, {
    message: 'حداقل یک مخاطب (audiences) یا یک کلاس هدف (classroomIds) باید انتخاب شود.',
    path: ['audiences'],
  });

export const updateAnnouncementBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    body: z.string().trim().min(1).max(20_000).optional(),
    priority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']).optional(),
    isPinned: z.boolean().optional(),
    audiences: z
      .array(z.enum(['ALL', 'MANAGERS', 'TEACHERS', 'STUDENTS', 'PARENTS']))
      .optional(),
    classroomIds: z.array(uuidSchema).optional(),
    publishedAt: z.coerce.date().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی اطلاعیه ارسال کنید.',
  });

/* ───────────────────────── J. Finance & Payments ───────────────────────── */

export const listPaymentsQuerySchema = paginationSchema.extend({
  studentProfileId: uuidSchema.optional(),
  classroomId: uuidSchema.optional(),
  status: z.enum(['PENDING', 'PAID', 'OVERDUE', 'CANCELLED']).optional(),
  academicYear: z.string().trim().max(20).optional(),
});

export const financeSummaryQuerySchema = z.object({
  academicYear: z.string().trim().max(20).optional(),
  classroomId: uuidSchema.optional(),
});

export const createPaymentBodySchema = z.object({
  studentProfileId: uuidSchema,
  title: z.string().trim().min(1, 'عنوان شهریه/پرداخت الزامی است.').max(160),
  amount: z.coerce.number().min(0, 'مبلغ نمی‌تواند منفی باشد.').max(999_999_999_999),
  dueDate: isoDateInput,
  status: z.enum(['PENDING', 'PAID', 'OVERDUE', 'CANCELLED']).default('PENDING'),
  method: z.enum(['CARD', 'ONLINE', 'CASH', 'TRANSFER']).nullable().optional(),
  receiptNo: z.string().trim().min(1).max(40).nullable().optional(),
  academicYear: z.string().trim().min(4).max(20),
  notes: z.string().trim().max(300).nullable().optional(),
  paidAt: z.coerce.date().nullable().optional(),
});

export const recordPaymentSettleBodySchema = z.object({
  method: z.enum(['CARD', 'ONLINE', 'CASH', 'TRANSFER']).default('CARD'),
  receiptNo: z.string().trim().min(1).max(40).optional(),
  paidAt: z.coerce.date().optional(),
  /**
   * Optional partial settlement amount (`0 < paidAmount < payment.amount`).
   * Because the frozen Prisma `PaymentStatus` enum contains `PENDING | PAID | OVERDUE | CANCELLED`
   * (and DB CHECK enforces `status = 'PAID' <=> paid_at IS NOT NULL`), a partial payment
   * atomically marks the settled portion as `PAID` and creates a companion `PENDING`
   * remainder row in the same transaction so outstanding balances remain 100% accurate.
   */
  paidAmount: z.coerce.number().gt(0).max(999_999_999_999).optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

export const updatePaymentBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    amount: z.coerce.number().min(0).max(999_999_999_999).optional(),
    dueDate: isoDateInput.optional(),
    status: z.enum(['PENDING', 'PAID', 'OVERDUE', 'CANCELLED']).optional(),
    method: z.enum(['CARD', 'ONLINE', 'CASH', 'TRANSFER']).nullable().optional(),
    receiptNo: z.string().trim().min(1).max(40).nullable().optional(),
    academicYear: z.string().trim().min(4).max(20).optional(),
    notes: z.string().trim().max(300).nullable().optional(),
    paidAt: z.coerce.date().nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد برای بروزرسانی رکورد مالی ارسال کنید.',
  });

/* ───────────────────────── L. School Settings ───────────────────────── */

export const updateSchoolSettingsBodySchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    motto: z.string().trim().max(160).nullable().optional(),
    principalName: z.string().trim().max(120).nullable().optional(),
    academicYear: z.string().trim().min(4).max(20).optional(),
    phone: z.string().trim().min(5).max(20).optional(),
    email: z.string().trim().email().max(120).nullable().optional(),
    website: z.string().trim().url('آدرس وب‌سایت نامعتبر است.').max(120).nullable().optional(),
    address: z.string().trim().min(1).max(300).optional(),
    city: z.string().trim().max(60).nullable().optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    timezone: z.string().trim().min(1).max(60).optional(),
    locale: z.string().trim().min(2).max(10).optional(),
    currency: z.string().trim().min(2).max(10).optional(),
    logoUrl: z.string().trim().url('نشانی لوگو باید یک URL معتبر باشد.').max(300).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'حداقل یک فیلد تنظیمات برای بروزرسانی ارسال کنید.',
  });
