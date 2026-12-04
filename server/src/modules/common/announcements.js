/**
 * Announcement read-access shared between the student and parent modules.
 *
 * An announcement is visible when it is published and not expired, its
 * audience is `ALL` or the caller's own type, and, if it is limited to some
 * classrooms, the caller belongs to one of them.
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
 * Prisma filter for announcements a caller may see right now.
 * The audience must match (or be unset) AND, when the announcement is narrowed
 * to classrooms, one of them must be the caller's.
 */
function visibleWhere(audienceType, classroomIds, now) {
  return {
    AND: [
      { publishedAt: { lte: now } },
      { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      {
        OR: [
          { audiences: { none: {} } },
          { audiences: { some: { audience: { in: ['ALL', audienceType] } } } },
        ],
      },
      {
        OR: [
          { classrooms: { none: {} } },
          ...(classroomIds.length > 0
            ? [{ classrooms: { some: { classroomId: { in: classroomIds } } } }]
            : []),
        ],
      },
    ],
  };
}

function isVisible(announcement, audienceType, classroomIds, now) {
  if (announcement.publishedAt > now) return false;
  if (announcement.expiresAt && announcement.expiresAt <= now) return false;

  const audienceTypes = announcement.audiences.map((item) => item.audience);
  const audienceOk =
    audienceTypes.length === 0 || audienceTypes.includes('ALL') || audienceTypes.includes(audienceType);
  const classroomOk =
    announcement.classrooms.length === 0 ||
    announcement.classrooms.some((item) => classroomIds.includes(item.classroomId));
  return audienceOk && classroomOk;
}

/**
 * @param {'STUDENTS'|'PARENTS'|'TEACHERS'} audienceType
 * @param {string[]} classroomIds classrooms the caller belongs to
 */
export async function listAnnouncementsForAudience(audienceType, classroomIds = []) {
  const announcements = await prisma.announcement.findMany({
    where: visibleWhere(audienceType, classroomIds, new Date()),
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
  if (!isVisible(announcement, audienceType, classroomIds, new Date())) {
    throw forbidden('شما به این اطلاعیه دسترسی ندارید.');
  }

  return formatAnnouncement(announcement);
}
