# TASK 01 — گزارش تحویل (Backend Foundation, Database & Authentication)

شاخه: `chore/BK-01-backend-foundation` · مسیر: `server/`
هیچ فایل فرانت‌اند (`.tsx/.ts` داخل `src/`، `package.json` ریشه، استایل‌ها) تغییر نکرده است.

---

## 1. یافته‌های بازرسی اولیه (Repository Audit)

| مورد | یافته | اثر روی طراحی بک‌اند |
| --- | --- | --- |
| استک فرانت | React 18 + TS + Vite 5 + Tailwind 3.4، `react-router-dom` 6 | بک‌اند کاملاً جدا در `server/`؛ بدون دست‌زدن به Vite |
| `package.json` ریشه | اسکریپت‌های `dev/build/lint/format`، `type: module`، بدون axios/react-query | وابستگی‌های بک‌اند فقط در `server/package.json` |
| احراز هویت فعلی | `src/features/auth/LoginPage.tsx` با ایمیل/رمز دمو و `AppContext.login` (شبیه‌سازی) | بک‌اند با شناسه ملی + JWT؛ فرانت در فاز یکپارچه‌سازی وصل می‌شود |
| داده‌های mock | `src/data/*` — ۲۴ دانش‌آموز، ۸ معلم، ۶ کلاس، ۱۲ درس، ۳۶ نمره، ۲۸ حضور، … | مدل‌ها/روابط Prisma بر اساس همان domain ساخته شد تا نگاشت ۱:۱ باشد |
| روتینگ / state | `src/app/router.tsx` + `AppContext` (auth + db + toasts) | API با کدهای enum (`PRESENT`, `PAID`, …) پاسخ می‌دهد؛ برچسب فارسی سمت UI می‌ماند |
| تداخل‌های بالقوه | `src/lib/axios.ts` و `src/lib/queryClient.ts` در `main` کامیت شده‌اند اما `axios` و `@tanstack/react-query` در `package.json` نیستند → `tsc -b` می‌شکند | **به تیم‌لید گزارش شد** (پایین §8)؛ این یک تسک فرانت است و من فایل توسعه‌دهنده‌ی دیگر را تغییر ندادم |
| پورت/CORS | Vite روی `5173` | `CORS_ORIGINS` پیش‌فرض شامل `http://localhost:5173` با `credentials: true` |

---

## 2. فایل‌های ایجادشده

```
server/
├── package.json                      # اسکریپت‌ها + وابستگی‌ها (express, prisma, jwt, bcrypt, zod, helmet, cors, rate-limit)
├── .env.example                      # همه متغیرها با توضیح (بدون مقدار واقعی)
├── .gitignore                        # .env, node_modules, coverage
├── docker-compose.yml                # PostgreSQL 17 + دیتابیس تست
├── docker/init-test-db.sql
├── README.md                         # راه‌اندازی، API، مدل امنیتی، اسکریپت‌ها
├── INTEGRATION_CONTRACT.md           # قرارداد Task 02/03 (روتر، پاسخ، پالیسی‌ها، مالکیت)
├── vitest.config.js
├── prisma/
│   ├── schema.prisma                 # ۲۱ مدل + ۱۴ enum
│   ├── migrations/20261202160746_init/migration.sql
│   ├── migrations/20261202160751_domain_constraints/migration.sql
│   ├── migrations/migration_lock.toml
│   └── seed.js                       # idempotent
├── src/
│   ├── app.js                        # createApp(): helmet → cors → json → cookies → context → routes → errors
│   ├── server.js                     # bootstrap + graceful shutdown
│   ├── config/environment.js         # اعتبارسنجی env با Zod (fail-fast)
│   ├── config/database.js            # PrismaClient مشترک + withTransaction()
│   ├── constants/roles.js · constants/http.js · constants/index.js
│   ├── errors/AppError.js · errors/index.js
│   ├── utils/response.js · asyncHandler.js · logger.js · password.js · tokens.js · audit.js · pagination.js · requestContext.js
│   ├── middlewares/authenticate.js · authorize.js · validate.js · errorHandler.js · rateLimit.js · requestLogger.js
│   ├── policies/resourceAccess.js · policies/index.js
│   ├── routes/index.js               # روتر اصلی + mount خودکار روترهای ویژگی
│   ├── routes/auth.routes.js         # /api/auth/*
│   └── services/auth.service.js
└── tests/
    ├── setup.js
    ├── helpers/db.js
    ├── unit/tokens.test.js · password.test.js · middlewares.test.js
    └── integration/auth.flow.test.js · rbac.policies.test.js
```

**فایل‌های modified:** هیچ (فقط افزودن پوشه‌ی جدید `server/`).

---

## 3. معماری بک‌اند

```
server.js ──▶ app.js ──▶ routes/index.js ──▶ /api/auth (TASK 01)
                                    └──────▶ /api/{admin,teacher,student,parent}  (Task 02/03 — خودکار mount)
                       │
                       ├─ middlewares: requestContext → requestLogger → rateLimit → authenticate → requirePasswordChanged → authorize → validate
                       └─ errorHandler + notFoundHandler (تنها نقطه‌ی تولید خطا)
```

- **قرارداد پاسخ واحد:** `{ success, data, meta? }` / `{ success:false, error:{code,message,details?}, requestId }`
- **خطاها:** `AppError` + فکتوری‌ها (`badRequest`, `unauthorized`, `forbidden`, `notFound`, `conflict`, `unprocessable`)
- **پایگاه‌داده:** Prisma Client مشترک، `withTransaction()` برای عملیات چندمرحله‌ای
- **پالیسی‌ها:** `policies/index.js` برای IDOR (مدیر/معلم/دانش‌آموز/ولی)
- **Audit:** `audit_logs` برای login/refresh/logout/تغییر رمز/دسترسی رد‌شده/seed

---

## 4. دیتابیس

۲۱ مدل: `User`, `StudentProfile`, `TeacherProfile`, `ParentProfile`, `ParentStudent`, `Classroom`, `Subject`,
`TeacherClass`, `Schedule`, `Grade`, `Attendance`, `Homework`, `HomeworkSubmission`, `Announcement`,
`AnnouncementAudience`, `AnnouncementClassroom`, `Payment`, `Message`, `RefreshToken`, `AuditLog`, `SchoolSettings`.

- UUID PK (`@db.Uuid` + `@default(uuid())`)، `national_id` یکتا، کد دانش‌آموزی/پرسنلی یکتا، `receipt_no` یکتا، `token_hash` یکتا
- `@@unique([studentProfileId, attendanceDate])` → «حضور یکتا برای هر دانش‌آموز در هر روز»
- `@@unique([homeworkId, studentProfileId])` → «یک تحویل برای هر تکلیف»
- CHECK های دامنه (migration دوم): `0 ≤ score ≤ maxScore ≤ 20`، `amount ≥ 0`، `PAID ⇒ paid_at NOT NULL`، `capacity > 0`، روز هفته `0..6`، `national_id ~ '^[0-9]{10}$'`
- ایندکس یکتای جزئی `users_single_manager_idx` → **حداکثر یک MANAGER در کل سامانه**
- حذف: وابسته‌ها `Cascade`، جداول مرجع `Restrict`، لینک‌های اختیاری `SetNull` (حذف نرم `User.deletedAt`)
- Seed idempotent: ۱ مدیر، ۶ معلم، ۱۲ دانش‌آموز، ۴ ولی، ۳ کلاس، ۶ درس، ۳۶ تخصیص/برنامه، ۳۶ نمره، ۷۲ حضور، ۱۲ تکلیف/تحویل، ۱۲ پرداخت، ۳ اطلاعیه، ۲ پیام، تنظیمات مدرسه — همه با `upsert`

---

## 5. احراز هویت و امنیت

| مورد | پیاده‌سازی |
| --- | --- |
| ورود | `POST /api/auth/login` با **شناسه ملی**؛ گذرواژه اولیه = شناسه ملی؛ bcrypt(12) |
| Access token | JWT HS256، `15m`، claim `pv` (نسخه‌ی گذرواژه) برای ابطال قطعی پس از تغییر رمز |
| Refresh token | ۴۸ بایت تصادفی، فقط SHA-256 در DB، کوکی `HttpOnly` + `SameSite` + `Secure` در production |
| چرخش | هر `/refresh` توکن قبلی را باطل و توکن جدید در همان `familyId` صادر می‌کند |
| تشخیص استفاده مجدد | ارائه‌ی توکن باطل‌شده ⇒ باطل‌سازی کل family + رکورد `TOKEN_REUSE_DETECTED` |
| تغییر رمز | نیازمند رمز فعلی، پالیسی قدرت، `mustChangePassword=false`، باطل‌سازی همه‌ی نشست‌ها، صدور جفت جدید |
| اولین ورود | `403 PASSWORD_CHANGE_REQUIRED` روی همه‌ی مسیرهای کسب‌وکار تا تغییر رمز |
| Rate limit | سراسری ۳۰۰/۱۵دقیقه، ورود ۱۰/۱۵دقیقه (کلید IP+شناسه ملی)، refresh ۳۰/۱۵دقیقه |
| هدرها | Helmet، `x-powered-by` خاموش، سقف ۱MB برای بدنه |
| لاگ | JSON ساختاریافته با redaction (`password/token/secret/hash` و الگوهای درون‌متنی) |
| خطا | در production هیچ stack/پیام داخلی برنمی‌گردد |

---

## 6. نتیجه‌ی اعتبارسنجی

| دستور | نتیجه |
| --- | --- |
| `npx prisma validate` | ✅ `The schema is valid` |
| `npx prisma generate` | ✅ Prisma Client v6.19.3 |
| `npx prisma migrate dev` | ✅ ۲ migration اعمال شد؛ `migrate status` → «Database schema is up to date» |
| `npm run db:seed` | ✅ اجرای دوباره هم بدون تکرار رکورد (idempotent) |
| `npm test` | ✅ **۵۲ تست / ۵ فایل، همه پاس** (۳ بار متوالی، بدون flake) |
| `npm run lint:check` | ✅ |
| `npm run build` (ریشه) | ⛔ مربوط به فرانت و از قبل شکسته — §8 |

تست دستی با curl روی سرور واقعی: `health` → ۲۰۰، `login` (شناسه ملی) → ۲۰۰ + کوکی HttpOnly،
`/me` → ۲۰۰، رمز ضعیف → ۴۲۲، رمز معتبر → ۲۰۰ و `mustChangePassword=false`، توکن قدیمی → ۴۰۱،
`refresh` (چرخش) → ۲۰۰، `logout` → ۲۰۰، `refresh` بعد از logout → ۴۰۱، مسیر ناموجود → ۴۰۴ با envelope.

---

## 7. یکپارچه‌سازی برای Task 02 و 03

روترهای شما به‌صورت **خودکار** mount می‌شوند، کافی است فایل را بسازید و `Router` را default export کنید:
`src/routes/{admin,teacher,student,parent}.routes.js` → `/api/{admin,teacher,student,parent}`.
جزئیات کامل (شکل روتر، پاسخ‌ها، پالیسی‌ها، مالکیت فایل‌ها، DoD) در `server/INTEGRATION_CONTRACT.md`.

---

## 8. مورد باز (خارج از دامنه‌ی این تسک)

`src/lib/axios.ts` و `src/lib/queryClient.ts` در `main` وجود دارند اما `axios` و `@tanstack/react-query`
در `package.json` نیستند؛ به همین دلیل `npm run build` ریشه از قبل شکسته است.
پیشنهاد: یا این دو فایل حذف شوند (بک‌اند واقعی اکنون سمت `server/` است)، یا در فاز اتصال فرانت، پکیج‌ها اضافه شوند.
همچنین اتصال `LoginPage` فعلی (ایمیل/رمز دمو) به `/api/auth/login` (شناسه ملی + JWT) یک تسک فرانت است و در دامنه‌ی Task 01 نیست.
