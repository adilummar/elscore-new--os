-- Slab pay fixes. Additive: one nullable column and three replaced checks. No existing row, rate or amount is changed.

-- 1. The student's grade when the class was verified. Recalculate uses it, so a later grade change cannot change the pay.
--    NULL on older classes and where no single grade was known: those keep using the student's current grade.
ALTER TABLE "tutor_class_records" ADD COLUMN "rate_grade_id" TEXT;

CREATE INDEX "tutor_class_records_rate_grade_id_idx" ON "tutor_class_records"("rate_grade_id");

ALTER TABLE "tutor_class_records" ADD CONSTRAINT "tutor_class_records_rate_grade_id_fkey"
  FOREIGN KEY ("rate_grade_id") REFERENCES "grades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Slabs also price O Level, A Level, IB MYP and IB Diploma. A new slab needs all 17 rates. Slabs created before this
--    keep their 13 rates and can still be assigned. Rates can only be added in the transaction that creates the slab, so
--    the 4 new grades cannot be slipped into an older slab.
CREATE OR REPLACE FUNCTION "tutor_salary_slab_rate_grade_check"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "grades" g WHERE g."id" = NEW."grade_id" AND g."code" IN
      ('KG','GRADE_1','GRADE_2','GRADE_3','GRADE_4','GRADE_5','GRADE_6','GRADE_7','GRADE_8',
       'GRADE_9','GRADE_10','GRADE_11','GRADE_12','O_LEVEL','A_LEVEL','IB_MYP','IB_DP')) THEN
    RAISE EXCEPTION 'Salary slab rates are only allowed for KG to Grade 12, O Level, A Level and IB'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "tutor_salary_slabs" s WHERE s."id" = NEW."slab_id" AND s.xmin = pg_current_xact_id()::xid) THEN
    RAISE EXCEPTION 'Salary slabs and their rates cannot be edited or deleted (a rate cannot be added later)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$fn$;

CREATE OR REPLACE FUNCTION "tutor_salary_slab_complete_check"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF (SELECT count(*) FROM "tutor_salary_slab_rates" r WHERE r."slab_id" = NEW."id") <> 17 THEN
    RAISE EXCEPTION 'A salary slab needs exactly one rate for each grade: KG to Grade 12, O Level, A Level and IB (slab %)', NEW."name"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$fn$;

-- 3. HR may start a tutor's FIRST slab in an earlier month, up to 12 months back. Changes still start next month, and the
--    first slab from a demo evaluation still starts this month. Classes that already have a rate are not touched.
CREATE OR REPLACE FUNCTION "tutor_slab_assignment_insert_check"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE
  this_month date := "tutor_slab_current_month"();
  last_live record;
BEGIN
  IF NEW."to_month" IS NOT NULL OR NEW."cancelled_at" IS NOT NULL THEN
    RAISE EXCEPTION 'A slab assignment is always added open and not cancelled' USING ERRCODE = 'check_violation';
  END IF;

  IF (SELECT count(*) FROM "tutor_salary_slab_rates" r WHERE r."slab_id" = NEW."slab_id") NOT IN (13, 17) THEN
    RAISE EXCEPTION 'The slab does not have a rate for every grade' USING ERRCODE = 'check_violation';
  END IF;

  SELECT a."slab_id", a."from_month" INTO last_live
  FROM "tutor_slab_assignments" a
  WHERE a."tutor_profile_id" = NEW."tutor_profile_id" AND a."cancelled_at" IS NULL
  ORDER BY a."from_month" DESC LIMIT 1;

  IF NOT FOUND THEN
    IF NEW."source" = 'HR_CHANGE' THEN
      RAISE EXCEPTION 'This tutor has no slab yet: use the first-assignment path, not a change' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."source" = 'DEMO_EVALUATION' AND NEW."from_month" <> this_month THEN
      RAISE EXCEPTION 'A first slab from the demo evaluation starts in the current month (%), not %', this_month, NEW."from_month" USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."from_month" > this_month OR NEW."from_month" < (this_month - interval '12 months')::date THEN
      RAISE EXCEPTION 'A first slab starts this month or up to 12 months earlier, not %', NEW."from_month" USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF NEW."source" <> 'HR_CHANGE' THEN
      RAISE EXCEPTION 'This tutor already has a slab: a new one is a change that starts next month' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."from_month" <> (this_month + interval '1 month')::date THEN
      RAISE EXCEPTION 'A slab change takes effect from next month (%), not %', (this_month + interval '1 month')::date, NEW."from_month"
        USING ERRCODE = 'check_violation';
    END IF;
    IF last_live."from_month" > this_month THEN
      RAISE EXCEPTION 'A slab change is already waiting for next month: cancel it first' USING ERRCODE = 'check_violation';
    END IF;
    IF last_live."slab_id" = NEW."slab_id" THEN
      RAISE EXCEPTION 'The tutor is already on this slab' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
