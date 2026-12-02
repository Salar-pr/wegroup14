/**
 * Role constants shared by auth, authorization and policies.
 * Mirrors the `Role` enum in `prisma/schema.prisma` (single source of truth).
 */
export const ROLES = Object.freeze({
  MANAGER: 'MANAGER',
  TEACHER: 'TEACHER',
  STUDENT: 'STUDENT',
  PARENT: 'PARENT',
});

export const ALL_ROLES = Object.freeze(Object.values(ROLES));

/** Roles allowed to write school-wide data. */
export const MANAGEMENT_ROLES = Object.freeze([ROLES.MANAGER]);

/** Roles that may read a given classroom's roster. */
export const CLASS_READ_ROLES = Object.freeze([ROLES.MANAGER, ROLES.TEACHER]);

/** Persian labels — handy for API responses consumed by the UI. */
export const ROLE_LABELS = Object.freeze({
  MANAGER: 'مدیر مدرسه',
  TEACHER: 'معلم',
  STUDENT: 'دانش‌آموز',
  PARENT: 'ولی دانش‌آموز',
});
