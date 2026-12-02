# مدرسه‌یار — Backend (TASK 01)

Backend foundation of the School Management System: **Node.js + Express (ESM) + PostgreSQL + Prisma + JWT**.
The React/Vite frontend at the repository root is untouched and remains the only UI.

```
server/
├── prisma/
│   ├── schema.prisma              # owned by TASK 01 — do not edit from other tasks
│   ├── migrations/                # init + domain constraints (CHECKs, single-manager index)
│   └── seed.js                    # idempotent synthetic demo data
├── src/
│   ├── app.js                     # express app factory (security → parsing → routes → errors)
│   ├── server.js                  # HTTP bootstrap + graceful shutdown
│   ├── config/
│   │   ├── environment.js         # zod-validated env (fails fast, never logs values)
│   │   └── database.js            # shared PrismaClient + withTransaction()
│   ├── constants/                 # roles.js, http.js (status codes, error codes)
│   ├── errors/                    # AppError + factory helpers
│   ├── utils/                     # response, asyncHandler, logger, password, tokens, audit, pagination
│   ├── middlewares/               # authenticate, authorize, validate, errorHandler, rateLimit, requestLogger
│   ├── policies/                  # resource-level authorization (IDOR defence)
│   ├── routes/
│   │   ├── index.js               # main router — mounts auth + feature routers
│   │   └── auth.routes.js         # /api/auth/*
│   └── services/
│       └── auth.service.js        # login / refresh / change-password logic
└── tests/                         # vitest + supertest (unit + PostgreSQL integration)
```

---

## 1. Quick start

```bash
cd server
cp .env.example .env         # then edit DATABASE_URL + JWT_ACCESS_SECRET
npm install

npx prisma validate          # schema sanity
npx prisma generate          # Prisma client
npx prisma migrate dev       # applies migrations (creates the DB objects)
npm run db:seed              # idempotent demo data
npm run dev                  # http://localhost:4000/api
```

### PostgreSQL without a local install

```bash
# server/docker-compose.yml is provided
docker compose up -d          # postgres 17 on localhost:5432 (school_admin / school_password)
```

### Demo accounts (password = national ID, must be changed on first login)

| Role    | National ID | Initial password |
| ------- | ----------- | ---------------- |
| MANAGER | `0010000001` | `0010000001`    |
| TEACHER | `0020000001` | `0020000001`    |
| STUDENT | `0030000001` | `0030000001`    |
| PARENT  | `0040000001` | `0040000001`    |

All IDs are synthetic (`00…`) — never real national IDs. Passwords are stored **only** as bcrypt hashes.

---

## 2. API contract

Base URL: `/api`. Every response uses one envelope:

```jsonc
// success
{ "success": true, "data": { … }, "meta": { … } }        // meta is optional
// failure
{ "success": false, "error": { "code": "FORBIDDEN", "message": "…", "details": [ … ] }, "requestId": "uuid" }
```

`requestId` is echoed in the `X-Request-Id` header (send one to correlate logs).

### Auth endpoints (`/api/auth`)

| Method | Path              | Auth            | Body / Cookie                         | Description |
| ------ | ----------------- | --------------- | ------------------------------------- | ----------- |
| POST   | `/login`          | –               | `{ nationalId, password }`            | Returns access token + sets HttpOnly refresh cookie. `mustChangePassword` tells the UI to force a password change. |
| POST   | `/refresh`        | refresh cookie  | –                                     | Rotates the refresh token (old one is revoked). |
| POST   | `/logout`         | optional bearer | –                                     | Revokes the session and clears the cookie. |
| POST   | `/change-password`| bearer          | `{ currentPassword, newPassword }`    | Works while `mustChangePassword` is true; clears the flag, kills every old session, returns a fresh pair. |
| GET    | `/me`             | bearer          | –                                     | Current user + role profile (student/teacher/parent). |

### Health

| Method | Path               | Description |
| ------ | ------------------ | ----------- |
| GET    | `/api/health`       | liveness (no DB) |
| GET    | `/api/health/ready` | readiness (checks PostgreSQL) |

### Login response shape

```jsonc
{
  "success": true,
  "data": {
    "user": {
      "id": "uuid", "nationalId": "0010000001",
      "firstName": "مسعود", "lastName": "امیری", "fullName": "مسعود امیری",
      "role": "MANAGER", "email": "manager@school.ir", "phone": "09120000000",
      "mustChangePassword": true, "isActive": true, "lastLoginAt": "…"
    },
    "accessToken": "eyJhbGciOi…",
    "accessTokenExpiresIn": "15m",
    "mustChangePassword": true
  }
}
```

The refresh token **only** travels in the `sm_refresh_token` HttpOnly cookie — it is never in a JSON body.

---

## 3. Authentication & session model

| Concern | Implementation |
| ------- | -------------- |
| Password storage | bcrypt, cost 12 (configurable) |
| Access token | JWT HS256, 15 min, `{ sub, role, type: "access" }`, re-validated against the DB on every request |
| Refresh token | 48 random bytes (opaque, **not** a JWT), SHA-256 hashed in `refresh_tokens`, 14 days |
| Rotation | every `/refresh` revokes the presented token and issues a new one in the same `familyId` |
| Reuse detection | presenting an already-revoked token revokes the whole family + writes a `TOKEN_REUSE_DETECTED` audit row |
| Password change | revokes all tokens, bumps `passwordChangedAt` (so older access tokens die instantly) |
| Cookies | `HttpOnly`, `SameSite=Lax` (configurable), `Secure` in production, `Path=/` |
| First login | `mustChangePassword=true` blocks every business endpoint except `/auth/me`, `/auth/change-password`, `/auth/logout` |
| Brute force | `loginLimiter` keyed by IP + national ID (10 / 15 min), global 300 / 15 min |

Access token verification against the DB means **deactivation, role change and password reset take effect immediately**.

---

## 4. Roles & resource-level authorization

Roles: `MANAGER`, `TEACHER`, `STUDENT`, `PARENT`.

- `authenticate` → `req.auth = { userId, role, mustChangePassword, name }`
- `requirePasswordChanged` → blocks pending-password accounts
- `authorize('MANAGER' | ['MANAGER','TEACHER'] | …)` → role gate
- `policies/index.js` → record-level gate (see §5 of `INTEGRATION_CONTRACT.md`)

| Role | Scope |
| ---- | ----- |
| MANAGER | whole school; exactly one account (enforced by a partial unique index) |
| TEACHER | only classrooms/subjects they are assigned to (`TeacherClass`, homeroom) |
| STUDENT | only their own profile and records |
| PARENT | only linked children, **read-only** |

Never rely on frontend role checks — the UI can be bypassed.

---

## 5. Database

20 models covering the whole school: `User`, `StudentProfile`, `TeacherProfile`, `ParentProfile`, `ParentStudent`, `Classroom`, `Subject`, `TeacherClass`, `Schedule`, `Grade`, `Attendance`, `Homework`, `HomeworkSubmission`, `Announcement`, `AnnouncementAudience`, `AnnouncementClassroom`, `Payment`, `Message`, `RefreshToken`, `AuditLog`, `SchoolSettings`.

Highlights

- UUID primary keys (`@db.Uuid`), `TEXT`-free enums for statuses.
- Unique: national ID, student/employee code, receipt number, refresh-token hash.
- `@@unique([studentProfileId, attendanceDate])` → one attendance row per student per day.
- `@@unique([homeworkId, studentProfileId])` → one submission per student per assignment.
- CHECK constraints (in `migrations/*_domain_constraints`): score `0..maxScore ≤ 20`, `amount >= 0`, PAID ⇒ `paid_at NOT NULL`, capacity `> 0`, Persian weekday `0..6`, national ID `^[0-9]{10}$`.
- Partial unique index `users_single_manager_idx` → **at most one MANAGER** in the whole database.
- Deletion policy: dependent records `Cascade`, lookups `Restrict`, optional links `SetNull`.
- Multi-step writes (login, rotation, password change, seed) run inside `withTransaction()`.

---

## 6. Scripts

| Script | Purpose |
| ------ | ------- |
| `npm run dev` | watch-mode API server |
| `npm start` | production start |
| `npm run prisma:validate` | validate the schema |
| `npm run prisma:generate` | regenerate the Prisma client |
| `npm run prisma:migrate` | `prisma migrate dev` |
| `npm run prisma:deploy` | `prisma migrate deploy` (CI/production) |
| `npm run db:seed` | idempotent seed |
| `npm run db:reset` | drop + migrate + seed |
| `npm test` | vitest (unit + integration; integration needs `TEST_DATABASE_URL`) |

---

## 7. Tests

```bash
# unit tests only (no database needed)
npm test

# full suite including the PostgreSQL integration tests
echo 'TEST_DATABASE_URL="postgresql://school_admin:school_password@localhost:5432/school_test?schema=public"' >> .env
npm test
```

Covered: token signing/verification, password hashing + policy, validation & error envelopes, role gates,
forged-role escalation, deactivated accounts, IDOR policies (student/parent/teacher scope), and the full
auth flow (login → forced password change → rotation → reuse detection → logout).

---

## 8. Security checklist

- [x] Helmet, strict CORS allow-list with credentials, 1 MB JSON cap
- [x] Zod validation on every request body/query/params (`validate`)
- [x] Centralized error handler; production 500s never leak messages or stacks
- [x] Structured logging with secret redaction (`password`, `token`, `secret`, `hash`, inline `password=…`)
- [x] Audit log for login success/failure, refresh, reuse, password change, logout, access denied
- [x] No secrets in the repository — `.env` is git-ignored, `.env.example` holds placeholders only
- [x] Rate limiting (global + login + refresh)
- [x] Refresh rotation + reuse detection + revoke-on-password-change
