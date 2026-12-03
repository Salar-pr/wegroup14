# Backend Integration Contract — for TASK 02 & TASK 03

> Owner: TASK 01 (backend foundation). **Do not modify** anything listed in §8 "Owned by TASK 01".
> Everything below is stable API you can build on from day one.

---

## 1. What already exists

| Piece | Path | Status |
| --- | --- | --- |
| Express app factory | `server/src/app.js` | ✅ ready |
| HTTP bootstrap | `server/src/server.js` | ✅ ready |
| Main router | `server/src/routes/index.js` | ✅ auto-mounts your routers |
| Auth router | `server/src/routes/auth.routes.js` | ✅ ready (`/api/auth/*`) |
| Prisma schema + migrations | `server/prisma/` | ✅ ready (frozen) |
| Seed data | `server/prisma/seed.js` | ✅ ready |
| Shared middleware / errors / utils / policies | `server/src/{middlewares,errors,utils,policies}` | ✅ ready |

**Your feature routers are mounted automatically as soon as the file exists** — no change to
`routes/index.js` is required (and you must not edit it).

```
server/src/routes/admin.routes.js     →  /api/admin
server/src/routes/teacher.routes.js   →  /api/teacher
server/src/routes/student.routes.js   →  /api/student
server/src/routes/parent.routes.js    →  /api/parent
```

---

## 2. How to create your router (required shape)

```js
// server/src/routes/admin.routes.js
import { Router } from 'express';
import { authenticate, requirePasswordChanged } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess, sendCreated, sendNoContent } from '../utils/response.js';
import { notFound, badRequest } from '../errors/AppError.js';
import { prisma } from '../config/database.js';
import { z } from 'zod';

const adminRouter = Router();

// Apply the shared guards once, at the top of your router.
adminRouter.use(authenticate, requirePasswordChanged, authorize('MANAGER'));

const listQuery = z.object({ page: z.coerce.number().min(1).default(1) });

adminRouter.get(
  '/students',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const [items, total] = await prisma.$transaction([
      prisma.studentProfile.findMany({
        skip: (req.query.page - 1) * 20,
        take: 20,
        include: { user: { select: { firstName: true, lastName: true, nationalId: true } } },
      }),
      prisma.studentProfile.count(),
    ]);
    return sendSuccess(res, items, { pagination: { total, page: req.query.page, pageSize: 20 } });
  }),
);

export default adminRouter;   // ✅ default export (preferred)
export { adminRouter };       // ✅ named export also accepted
```

Rules

1. Export the router as **default** (or as `<area>Router`).
2. Never mount `/api/auth` again — it belongs to TASK 01.
3. Always `authenticate` + `requirePasswordChanged` + `authorize(...)` inside your router.
4. Use `asyncHandler` for every async handler (Express 4 does not catch rejections).
5. Respond **only** with `sendSuccess` / `sendCreated` / `sendNoContent`.
6. Throw `AppError` helpers (`notFound`, `badRequest`, `forbidden`, `conflict`, …) instead of writing error responses by hand.
7. Validate input with `validate({ body, query, params })` + Zod schemas.
8. Never select `passwordHash`; never return `refreshToken`/hashes.

---

## 3. Response envelope (use the helpers)

```js
import { sendSuccess, sendCreated, sendNoContent, buildPaginated } from '../utils/response.js';

return sendSuccess(res, data);                 // 200 { success:true, data }
return sendCreated(res, data);                 // 201
return sendNoContent(res);                     // 204
```

List + pagination:

```js
const { data, meta } = buildPaginated(items, total, page, pageSize);
return sendSuccess(res, data, meta);
// → { success:true, data:[…], meta:{ pagination:{ total, page, pageSize, totalPages, hasNextPage, hasPreviousPage } } }
```

Errors are produced by throwing — the central handler serialises them:

```jsonc
{ "success": false, "error": { "code": "RESOURCE_NOT_FOUND", "message": "…", "details": […] }, "requestId": "…" }
```

| Helper | HTTP | code |
| --- | --- | --- |
| `badRequest(msg, details)` | 400 | `VALIDATION_ERROR` |
| `unauthorized()` | 401 | `UNAUTHORIZED` |
| `forbidden()` | 403 | `FORBIDDEN` |
| `notFound()` | 404 | `RESOURCE_NOT_FOUND` |
| `conflict(msg, details)` | 409 | `RESOURCE_CONFLICT` |
| `unprocessable(msg, details)` | 422 | `VALIDATION_ERROR` |
| `internal()` | 500 | `INTERNAL_ERROR` |

Frontend switches on `error.code`, so keep the codes stable.

---

## 4. Authentication in your routes

`authenticate` puts this on the request:

```ts
req.auth = {
  userId: string;            // User.id (uuid)
  role: 'MANAGER' | 'TEACHER' | 'STUDENT' | 'PARENT';
  mustChangePassword: boolean;
  name: string;
}
```

`authorize(...)`: `authorize('MANAGER')`, `authorize(['MANAGER','TEACHER'])`,
plus shorthands `managerOnly`, `teacherOrManager`, `studentOnly`, `parentOnly`,
`authorizeOwnerOrManager(req => req.params.userId)`.

- Access token: `Authorization: Bearer <accessToken>` (15 min).
- Refresh: cookie `sm_refresh_token` → `POST /api/auth/refresh`. The browser must send cookies
  (`fetch(..., { credentials: 'include' })`); CORS already allows the configured origins.
- `403 PASSWORD_CHANGE_REQUIRED` → the UI must force `POST /api/auth/change-password`.

---

## 5. Resource-level policies (IDOR defence — mandatory)

Role middleware is not enough: a TEACHER may hit `/students/:id` but must only reach **their own** students.
Use `server/src/policies/index.js`:

```js
import {
  readableStudentIds,        // Promise<string[] | null>  (null = unrestricted, MANAGER)
  assertStudentReadAccess,   // (auth, studentProfileId)
  assertStudentWriteAccess,  // (auth, studentProfileId)  — PARENT/STUDENT always denied
  assertClassroomReadAccess, // (auth, classroomId)
  assertTeacherTeaches,      // (auth, { classroomId, subjectId })
  assertSelfOrManager,       // (auth, userId)
  getStudentProfileIdByUserId,
  getTeacherProfileIdByUserId,
  getParentChildStudentIds,
} from '../policies/index.js';
```

Typical list endpoint:

```js
const allowed = await readableStudentIds(req.auth);            // null → manager
const where = allowed ? { id: { in: allowed } } : {};
const students = await prisma.studentProfile.findMany({ where });
```

Typical detail endpoint:

```js
await assertStudentReadAccess(req.auth, req.params.studentId);  // throws 403 when out of scope
```

**Hard rules**

- STUDENT → only their own records.
- PARENT → only linked children, read-only (never `assertStudentWriteAccess`).
- TEACHER → only assigned classrooms/subjects.
- MANAGER → everything; there is exactly one manager row (DB-enforced).

---

## 6. Database usage

```js
import { prisma, withTransaction } from '../config/database.js';
```

- Use the shared client — never `new PrismaClient()` in a feature module.
- Multi-step writes **must** use `withTransaction`:

```js
await withTransaction(async (tx) => {
  const student = await tx.studentProfile.create({ data: { … } });
  await tx.parentStudent.create({ data: { studentProfileId: student.id, … } });
});
```

- Lookup helpers you will need (all exist in `schema.prisma`):
  `studentProfile`, `teacherProfile`, `parentProfile`, `parentStudent`, `classroom`, `subject`,
  `teacherClass`, `schedule`, `grade`, `attendance`, `homework`, `homeworkSubmission`,
  `announcement`, `announcementAudience`, `payment`, `message`, `auditLog`, `schoolSettings`.
- Money: `Decimal(14,2)` Toman. Scores: `Decimal(4,2)`, `0..20` (DB CHECK).
- Attendance is **one row per student per day** (`@@unique([studentProfileId, attendanceDate])`) — upsert, don't insert blindly.
- Homework submission is **one row per student per homework** (`@@unique([homeworkId, studentProfileId])`).

### Ownership / permissions of the schema

`server/prisma/schema.prisma` and `server/prisma/migrations/**` are **owned by TASK 01**.
If you need a new field/table, open a request — do not edit them, or migrations will diverge.

---

## 7. Suggested endpoint map (agreed split)

| Area | Mount | Suggested resources |
| --- | --- | --- |
| Admin (Task 02) | `/api/admin` | dashboard summary, students, teachers, classrooms, subjects, grades, attendance, homework, announcements, payments, settings |
| Teacher (Task 02/03) | `/api/teacher` | my classes, my students, attendance sheet, grade entry, homework, submissions |
| Student (Task 03) | `/api/student` | my profile, my grades, my attendance, my homework, my payments, announcements, messages |
| Parent (Task 03) | `/api/parent` | my profile, my children (read-only), child grades/attendance/homework/payments, messages |

Persian UI labels stay in the frontend; the API returns enum codes (`PRESENT`, `PAID`, `MATH-1`, …)
plus the fields the UI needs — no translated status strings in the payload.

---

## 8. Owned by TASK 01 — do not modify

```
server/prisma/**                    (schema + migrations + seed)
server/src/app.js
server/src/server.js
server/src/config/**
server/src/constants/**
server/src/errors/**
server/src/utils/**
server/src/middlewares/**
server/src/policies/**
server/src/routes/index.js
server/src/routes/auth.routes.js
server/src/services/auth.service.js
server/package.json   server/.env.example   server/README.md
```

**Yours to create:** `server/src/routes/{admin,teacher,student,parent}.routes.js` (and any helper files
you keep under `server/src/modules/**`). If a shared helper is missing, request it from TASK 01 instead of
duplicating it.

---

## 9. Local workflow

```bash
cd server
cp .env.example .env
npm install
npx prisma migrate dev        # room DB ready
npm run db:seed               # demo rows incl. one class, grades, attendance
npm run dev                   # http://localhost:4000/api
npm test                      # 52 tests, incl. PostgreSQL integration
```

Frontend dev server: `npm run dev` at the repository root (`http://localhost:5173`, already whitelisted in
`CORS_ORIGINS`).

---

## 10. Definition of done for a feature router

- [ ] Router exports a default Express Router, mounted automatically under its area prefix
- [ ] `authenticate` + `requirePasswordChanged` + `authorize(...)` applied
- [ ] Every body/query/params validated with Zod via `validate`
- [ ] Responses use `sendSuccess` / `sendCreated` / `buildPaginated`
- [ ] Errors thrown with `AppError` helpers (codes from `constants/http.js`)
- [ ] Record access checked with `policies/index.js`
- [ ] Multi-step writes inside `withTransaction`
- [ ] No `passwordHash`, tokens or hashes in any response or log
- [ ] Integration tests added under `server/tests/**`
