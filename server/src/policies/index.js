/**
 * Public policy surface — import from `policies/index.js`, never from files.
 *
 * Example (Task 03, student router):
 *   import { readableStudentIds, assertStudentReadAccess } from '../../policies/index.js';
 *   const allowed = await readableStudentIds(req.auth);          // null = all
 *   const where = allowed ? { id: { in: allowed } } : {};
 */
export {
  readableStudentIds,
  getStudentProfileIdByUserId,
  getTeacherProfileIdByUserId,
  getParentProfileIdByUserId,
  getParentChildStudentIds,
  assertStudentReadAccess,
  assertStudentWriteAccess,
  assertClassroomReadAccess,
  assertTeacherTeaches,
  assertSelfOrManager,
} from './resourceAccess.js';
