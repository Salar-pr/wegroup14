-- ─────────────────────────────────────────────────────────────────────────────
-- Domain constraints that Prisma does not model natively.
-- Applied on top of the `init` migration. Safe to re-run on a fresh database
-- (Prisma tracks it in _prisma_migrations), and every statement is idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

-- National ID must be a 10-digit synthetic string (login identifier).
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_national_id_format_check";
ALTER TABLE "users"
  ADD CONSTRAINT "users_national_id_format_check"
  CHECK ("national_id" ~ '^[0-9]{10}$');

-- Exactly one MANAGER may exist in the whole school.
CREATE UNIQUE INDEX IF NOT EXISTS "users_single_manager_idx"
  ON "users" ("role")
  WHERE "role" = 'MANAGER';

-- Grade values must stay inside the 0..20 Iranian grading scale.
ALTER TABLE "grades" DROP CONSTRAINT IF EXISTS "grades_score_range_check";
ALTER TABLE "grades"
  ADD CONSTRAINT "grades_score_range_check"
  CHECK ("score" >= 0 AND "score" <= "max_score");

ALTER TABLE "grades" DROP CONSTRAINT IF EXISTS "grades_max_score_check";
ALTER TABLE "grades"
  ADD CONSTRAINT "grades_max_score_check"
  CHECK ("max_score" > 0 AND "max_score" <= 20);

ALTER TABLE "grades" DROP CONSTRAINT IF EXISTS "grades_coefficient_check";
ALTER TABLE "grades"
  ADD CONSTRAINT "grades_coefficient_check"
  CHECK ("coefficient" BETWEEN 1 AND 10);

-- GPA on the student profile follows the same scale.
ALTER TABLE "student_profiles" DROP CONSTRAINT IF EXISTS "student_profiles_gpa_range_check";
ALTER TABLE "student_profiles"
  ADD CONSTRAINT "student_profiles_gpa_range_check"
  CHECK ("gpa" IS NULL OR ("gpa" >= 0 AND "gpa" <= 20));

-- Homework scores.
ALTER TABLE "homework" DROP CONSTRAINT IF EXISTS "homework_max_score_check";
ALTER TABLE "homework"
  ADD CONSTRAINT "homework_max_score_check"
  CHECK ("max_score" > 0 AND "max_score" <= 20);

ALTER TABLE "homework_submissions" DROP CONSTRAINT IF EXISTS "submissions_score_range_check";
ALTER TABLE "homework_submissions"
  ADD CONSTRAINT "submissions_score_range_check"
  CHECK ("score" IS NULL OR ("score" >= 0 AND "score" <= 20));

-- Payment integrity: non-negative amount, and PAID rows must carry a paid date
-- while unpaid rows must not.
ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_amount_check";
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_check"
  CHECK ("amount" >= 0);

ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_paid_at_consistency_check";
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_paid_at_consistency_check"
  CHECK (
    ("status" = 'PAID' AND "paid_at" IS NOT NULL)
    OR ("status" <> 'PAID' AND "paid_at" IS NULL)
  );

-- Classroom capacity must be positive.
ALTER TABLE "classrooms" DROP CONSTRAINT IF EXISTS "classrooms_capacity_check";
ALTER TABLE "classrooms"
  ADD CONSTRAINT "classrooms_capacity_check"
  CHECK ("capacity" > 0);

-- Timetable sanity: Persian week 0..6 and periods starting at 1.
ALTER TABLE "schedules" DROP CONSTRAINT IF EXISTS "schedules_day_period_check";
ALTER TABLE "schedules"
  ADD CONSTRAINT "schedules_day_period_check"
  CHECK ("day_of_week" BETWEEN 0 AND 6 AND "period" BETWEEN 1 AND 12);

-- Homework deadline cannot precede the assignment date.
ALTER TABLE "homework" DROP CONSTRAINT IF EXISTS "homework_due_date_check";
ALTER TABLE "homework"
  ADD CONSTRAINT "homework_due_date_check"
  CHECK ("due_date" >= "assigned_at");

-- Refresh token expiry must be in the future of its creation.
ALTER TABLE "refresh_tokens" DROP CONSTRAINT IF EXISTS "refresh_tokens_expiry_check";
ALTER TABLE "refresh_tokens"
  ADD CONSTRAINT "refresh_tokens_expiry_check"
  CHECK ("expires_at" > "created_at");
