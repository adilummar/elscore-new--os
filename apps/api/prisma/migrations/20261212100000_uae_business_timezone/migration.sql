-- The business timezone is now the UAE (Asia/Dubai), not India. The tutor pay-slab "current month" follows the UAE
-- month, the same as SYSTEM_TIMEZONE in the API. Only the function body changes: stored months (first-of-month
-- DATEs) stay as they are, and the two calendars only differ for 1h30 around midnight at the turn of a month.
CREATE OR REPLACE FUNCTION "tutor_slab_current_month"() RETURNS date LANGUAGE sql STABLE AS $fn$
  SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Dubai')::date
$fn$;

-- New working schedules default to the UAE. Existing schedules keep the timezone they were saved with
-- (change it in Settings).
ALTER TABLE "global_working_schedules" ALTER COLUMN "timezone" SET DEFAULT 'Asia/Dubai';
