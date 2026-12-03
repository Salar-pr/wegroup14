import { asyncHandler } from '../../utils/asyncHandler.js';
import { buildPaginated, sendCreated, sendSuccess } from '../../utils/response.js';
import * as messagesService from './messages.service.js';

export const sendMessageHandler = asyncHandler(async (req, res) => {
  const message = await messagesService.sendMessage(req.auth, req.body);
  return sendCreated(res, message);
});

export const listMessagesHandler = asyncHandler(async (req, res) => {
  const { page, pageSize } = req.query;
  const { items, total } = await messagesService.listMessages(req.auth, { page, pageSize });
  const { data, meta } = buildPaginated(items, total, page, pageSize);
  return sendSuccess(res, data, meta);
});

export const getMessageHandler = asyncHandler(async (req, res) => {
  const message = await messagesService.getMessage(req.auth, req.params.id);
  return sendSuccess(res, message);
});
