-- Variable pay (payroll additions: incentives, commissions, overtime) needs the employee's
-- Department Head's approval before the run can be finalized (client document Module 8,
-- owner decision 2026-12-22). Items on runs finalized before this rule keep no decision.
ALTER TABLE "payroll_entry_items"
  ADD COLUMN "approved_by" TEXT,
  ADD COLUMN "approved_at" TIMESTAMP(3),
  ADD COLUMN "rejected_by" TEXT,
  ADD COLUMN "rejected_at" TIMESTAMP(3),
  ADD COLUMN "reject_reason" TEXT;

-- A decision is made once: approved or turned down, never both.
ALTER TABLE "payroll_entry_items"
  ADD CONSTRAINT "payroll_entry_items_one_decision" CHECK ("approved_at" IS NULL OR "rejected_at" IS NULL);

-- Items stay immutable apart from switching them off and recording the decision, once.
-- Everything is still frozen once the run is finalized or cancelled.
CREATE OR REPLACE FUNCTION payroll_items_guard_update() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'active' - 'approved_by' - 'approved_at' - 'rejected_by' - 'rejected_at' - 'reject_reason')
     IS DISTINCT FROM (to_jsonb(OLD) - 'active' - 'approved_by' - 'approved_at' - 'rejected_by' - 'rejected_at' - 'reject_reason') THEN
    RAISE EXCEPTION 'payroll items are immutable; switch the item off and add a new one';
  END IF;
  IF (OLD."approved_at" IS NOT NULL AND (NEW."approved_at" IS DISTINCT FROM OLD."approved_at" OR NEW."approved_by" IS DISTINCT FROM OLD."approved_by"))
     OR (OLD."rejected_at" IS NOT NULL AND (NEW."rejected_at" IS DISTINCT FROM OLD."rejected_at" OR NEW."rejected_by" IS DISTINCT FROM OLD."rejected_by" OR NEW."reject_reason" IS DISTINCT FROM OLD."reject_reason")) THEN
    RAISE EXCEPTION 'a variable pay decision is made once and never changed';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "payroll_entries" e JOIN "payroll_runs" r ON r."id" = e."run_id"
    WHERE e."id" = OLD."entry_id" AND r."status" IN ('FINALIZED', 'CANCELLED')
  ) THEN
    RAISE EXCEPTION 'the items of a finalized or cancelled payroll run are frozen';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
