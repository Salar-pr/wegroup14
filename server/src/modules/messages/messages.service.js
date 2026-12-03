/**
 * Messaging module — parent ↔ school administration.
 *
 * Scope (per the Task 03 contract): a PARENT may message the school
 * administration (the MANAGER account), and the MANAGER may reply. Teachers
 * never receive these messages — there is no approved communication
 * permission for that in this task.
 *
 * These services are role-aware and framework-agnostic so they can be
 * mounted from either the parent router (owned here) or a future admin
 * router (owned by another task) without duplicating logic.
 */
import { prisma } from '../../config/database.js';
import { forbidden, notFound } from '../../errors/AppError.js';
import { ROLES } from '../../constants/roles.js';

const USER_SELECT = { id: true, firstName: true, lastName: true, role: true };

async function getActiveManager() {
  const manager = await prisma.user.findFirst({
    where: { role: ROLES.MANAGER, isActive: true, deletedAt: null },
    select: { id: true },
  });
  if (!manager) throw notFound('حساب مدیر مدرسه یافت نشد.');
  return manager;
}

function formatMessage(message) {
  return {
    id: message.id,
    subject: message.subject,
    body: message.body,
    readAt: message.readAt,
    createdAt: message.createdAt,
    sender: message.sender,
    receiver: message.receiver,
  };
}

/**
 * @param {{userId:string, role:string}} auth
 * @param {{subject?:string, body:string, receiverUserId?:string}} payload
 */
export async function sendMessage(auth, { subject, body, receiverUserId }) {
  let targetReceiverId;

  if (auth.role === ROLES.PARENT) {
    // A parent can only ever reach school administration — the receiver is
    // never taken from the request body, which prevents messaging arbitrary
    // users (teachers included).
    const manager = await getActiveManager();
    targetReceiverId = manager.id;
  } else if (auth.role === ROLES.MANAGER) {
    if (!receiverUserId) throw forbidden('گیرنده پیام مشخص نشده است.');
    const receiver = await prisma.user.findFirst({
      where: { id: receiverUserId, role: ROLES.PARENT, deletedAt: null },
      select: { id: true },
    });
    if (!receiver) throw notFound('ولی گیرنده یافت نشد.');
    targetReceiverId = receiver.id;
  } else {
    throw forbidden('این نقش اجازه ارسال پیام را ندارد.');
  }

  const message = await prisma.message.create({
    data: { senderUserId: auth.userId, receiverUserId: targetReceiverId, subject, body },
    include: { sender: { select: USER_SELECT }, receiver: { select: USER_SELECT } },
  });
  return formatMessage(message);
}

/** Lists only the conversations the caller is a sender or receiver of. */
export async function listMessages(auth, { page, pageSize }) {
  const where = { OR: [{ senderUserId: auth.userId }, { receiverUserId: auth.userId }] };

  const [items, total] = await prisma.$transaction([
    prisma.message.findMany({
      where,
      include: { sender: { select: USER_SELECT }, receiver: { select: USER_SELECT } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.message.count({ where }),
  ]);

  return { items: items.map(formatMessage), total };
}

export async function getMessage(auth, messageId) {
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: { sender: { select: USER_SELECT }, receiver: { select: USER_SELECT } },
  });
  if (!message) throw notFound('پیام یافت نشد.');
  if (message.senderUserId !== auth.userId && message.receiverUserId !== auth.userId) {
    throw forbidden('شما به این پیام دسترسی ندارید.');
  }

  if (message.receiverUserId === auth.userId && !message.readAt) {
    const updated = await prisma.message.update({
      where: { id: messageId },
      data: { readAt: new Date() },
      include: { sender: { select: USER_SELECT }, receiver: { select: USER_SELECT } },
    });
    return formatMessage(updated);
  }
  return formatMessage(message);
}
