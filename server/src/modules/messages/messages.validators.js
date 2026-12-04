import { z } from 'zod';

export const sendMessageSchema = z.object({
  subject: z.string().trim().max(160).optional(),
  body: z.string({ required_error: 'متن پیام الزامی است.' }).trim().min(1, 'متن پیام الزامی است.').max(5000),
  // Only used by MANAGER replies - ignored (server-derived) for PARENT senders.
  receiverUserId: z.string().uuid('شناسه گیرنده نامعتبر است.').optional(),
});

export const listMessagesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const messageIdParamSchema = z.object({
  id: z.string().uuid('شناسه پیام نامعتبر است.'),
});
