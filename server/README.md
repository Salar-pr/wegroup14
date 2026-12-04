# مدرسه‌یار - Backend

API سامانه مدرسه‌یار با Node.js، Express، PostgreSQL، Prisma و JWT.

## راه‌اندازی

```bash
cd server
cp .env.example .env        # DATABASE_URL و JWT_ACCESS_SECRET را تنظیم کنید
npm install
npx prisma migrate dev
npm run db:seed
npm run dev                 # http://localhost:4000/api
```

اگر PostgreSQL نصب ندارید:

```bash
docker compose up -d
```

## حساب‌های نمونه

رمز اولیه هر حساب همان کد ملی است و در اولین ورود باید عوض شود.

| نقش | کد ملی |
| --- | --- |
| MANAGER | `0010000001` |
| TEACHER | `0020000001` |
| STUDENT | `0030000001` |
| PARENT | `0040000001` |

## مسیرها

| مسیر | توضیح |
| --- | --- |
| `/api/auth` | login، refresh، logout، change-password، me |
| `/api/admin` | مدیریت کاربران، دانش‌آموزان، معلم‌ها، کلاس‌ها، دروس، حضور و غیاب، نمرات، تکالیف، اطلاعیه‌ها، شهریه و پیام‌ها (فقط مدیر) |
| `/api/teacher` | کلاس‌ها و دانش‌آموزان خود معلم، ثبت حضور، نمره، تکلیف و اطلاعیه کلاس |
| `/api/student` | پروفایل، برنامه، نمرات، حضور، تکالیف و اطلاعیه‌ها |
| `/api/parent` | اطلاعات فرزندان، شهریه، اطلاعیه‌ها و پیام به مدرسه |
| `/api/health` | وضعیت سرور (`/api/health/ready` اتصال دیتابیس را هم چک می‌کند) |

شکل پاسخ‌ها:

```json
{ "success": true, "data": {}, "meta": {} }
{ "success": false, "error": { "code": "FORBIDDEN", "message": "..." }, "requestId": "..." }
```

## احراز هویت

- access token از نوع JWT با عمر ۱۵ دقیقه در هدر `Authorization: Bearer ...`
- refresh token فقط در کوکی HttpOnly (`sm_refresh_token`) و در هر refresh عوض می‌شود
- تا وقتی رمز اولیه عوض نشده، فقط `/auth/me`، `/auth/change-password` و `/auth/logout` در دسترس است
- دسترسی هر نقش به رکوردها در `src/policies` و policyهای هر ماژول چک می‌شود (معلم فقط کلاس‌های خودش، ولی فقط فرزندان خودش)

## اسکریپت‌ها

| اسکریپت | کار |
| --- | --- |
| `npm run dev` | اجرای سرور با watch |
| `npm start` | اجرای سرور |
| `npm run prisma:deploy` | اعمال migrationها روی دیتابیس production |
| `npm run db:seed` | داده نمونه |
| `npm run db:reset` | پاک کردن و ساخت دوباره دیتابیس |
| `npm test` | اجرای تست‌ها (برای تست‌های دیتابیسی `TEST_DATABASE_URL` لازم است) |
