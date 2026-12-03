import { z } from 'zod';

export const gradesQuerySchema = z.object({
  subjectId: z.string().uuid('شناسه درس نامعتبر است.').optional(),
});

export const attendanceQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const homeworkListQuerySchema = z.object({
  status: z.enum(['PENDING', 'SUBMITTED', 'LATE', 'GRADED']).optional(),
});

export const homeworkIdParamSchema = z.object({
  id: z.string().uuid('شناسه تکلیف نامعتبر است.'),
});

export const announcementIdParamSchema = z.object({
  id: z.string().uuid('شناسه اطلاعیه نامعتبر است.'),
});

/**
 * No real file storage exists yet — a submission only carries lightweight
 * metadata (answer text and/or an attachment *name*, never file bytes).
 */
export const submitHomeworkBodySchema = z
  .object({
    answerText: z.string().trim().min(1).max(5000).optional(),
    attachmentName: z.string().trim().min(1).max(200).optional(),
    note: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((value) => value.answerText || value.attachmentName || value.note, {
    message: 'حداقل یکی از متن پاسخ، یادداشت یا نام پیوست باید ارسال شود.',
  });
