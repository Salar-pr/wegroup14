/**
 * Announcement read-access shared between the student and parent modules.
 *
 * An announcement is visible to a caller when either:
 *  - it targets audience `ALL` or the caller's own audience type
 *    (`STUDENTS` / `PARENTS`), or
 *  - it is explicitly narrowed to one of the caller's classrooms.
 */
import { prisma } from '../../config/database.js';
import { forbidden, notFound } from '../../errors/AppError.js';

const INCLUDE = {
  audiences: true,
  classrooms: true,
  author: { select: { firstName: true, lastName: true, role: true } },
};

export function formatAnnouncement(announcement) {
  return {
    id: announcement.id,
    title: announcement.title,
    body: announcement.body,
    priority: announcement.priority,
    isPinned: announcement.isPinned,
    publishedAt: announcement.publishedAt,
    expiresAt: announcement.expiresAt,
    author: announcement.author,
    audiences: announcement.audiences.map((item) => item.audience),
  };
}

/**
 * @param {'STUDENTS'|'PARENTS'} audienceType
 * @param {string[]} classroomIds classrooms the caller may see narrowed announcements for
 */
export async function listAnnouncementsForAudience(audienceType, classroomIds = []) {
  const now = new Date();
  const orConditions = [{ audiences: { some: { audience: { in: ['ALL', audienceType] } } } }];
  if (classroomIds.length > 0) {
    orConditions.push({ classrooms: { some: { classroomId: { in: classroomIds } } } });
  }

  const announcements = await prisma.announcement.findMany({
    where: {
      AND: [{ OR: orConditions }, { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }],
    },
    include: INCLUDE,
    orderBy: [{ isPinned: 'desc' }, { publishedAt: 'desc' }],
  });

  return announcements.map(formatAnnouncement);
}

export async function getAnnouncementForAudience(announcementId, audienceType, classroomIds = []) {
  const announcement = await prisma.announcement.findUnique({
    where: { id: announcementId },
    include: INCLUDE,
  });
  if (!announcement) throw notFound('اطلاعیه یافت نشد.');

  const audienceTypes = announcement.audiences.map((item) => item.audience);
  const classroomMatch = announcement.classrooms.some((item) => classroomIds.includes(item.classroomId));
  const allowed = audienceTypes.includes('ALL') || audienceTypes.includes(audienceType) || classroomMatch;
  if (!allowed) throw forbidden('شما به این اطلاعیه دسترسی ندارید.');

  return formatAnnouncement(announcement);
}
