import { z } from 'zod';

export { attendanceQuerySchema, gradesQuerySchema, homeworkListQuerySchema } from '../student/student.validators.js';

export const studentIdParamSchema = z.object({
  studentId: z.string().uuid('شناسه دانش‌آموز نامعتبر است.'),
});
