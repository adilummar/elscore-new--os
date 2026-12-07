-- Payroll (client document Module 8): a run starts as "Preparing" while HR gathers the inputs, and Finance
-- records the transaction reference when it pays a salary advance.
ALTER TYPE "FinancePayrollRunStatus" ADD VALUE IF NOT EXISTS 'PREPARING' BEFORE 'PENDING_REVIEW';

ALTER TABLE "salary_advances" ADD COLUMN "payment_method" TEXT;
ALTER TABLE "salary_advances" ADD COLUMN "payment_reference" TEXT;

-- The payment method and reference are set together with the payment, like the account and date.
CREATE OR REPLACE FUNCTION salary_advances_guard_update() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'REJECTED' THEN
    RAISE EXCEPTION 'a rejected advance cannot be changed';
  END IF;
  IF OLD."status" = 'PAID' THEN
    IF (to_jsonb(NEW) - 'recovered') IS DISTINCT FROM (to_jsonb(OLD) - 'recovered') THEN
      RAISE EXCEPTION 'a paid advance can only have its recovered amount updated';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'approved_by' - 'approved_at' - 'decision_note' - 'paid_by' - 'paid_at' - 'account_id' - 'ledger_entry_id' - 'recovered' - 'payment_method' - 'payment_reference')
     IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'approved_by' - 'approved_at' - 'decision_note' - 'paid_by' - 'paid_at' - 'account_id' - 'ledger_entry_id' - 'recovered' - 'payment_method' - 'payment_reference') THEN
    RAISE EXCEPTION 'the employee, amount and reason of an advance cannot be changed';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (OLD."status" = 'REQUESTED' AND NEW."status" IN ('APPROVED', 'REJECTED'))
    OR (OLD."status" = 'APPROVED' AND NEW."status" = 'PAID')) THEN
    RAISE EXCEPTION 'invalid advance status change % to %', OLD."status", NEW."status";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
