-- CreateEnum
CREATE TYPE "FinancePayrollRunStatus" AS ENUM ('PENDING_REVIEW', 'RETURNED', 'FINALIZED', 'CANCELLED');
-- CreateEnum
CREATE TYPE "PayrollItemKind" AS ENUM ('ADDITION', 'DEDUCTION');
-- CreateEnum
CREATE TYPE "AdvanceStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PAID', 'REJECTED');
-- CreateTable
CREATE TABLE "employee_salary_terms" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "currency" "Currency" NOT NULL,
    "base_salary" DECIMAL(14,2) NOT NULL,
    "allowances" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "recurring_deductions" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "effective_from" DATE NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "employee_salary_terms_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "salary_advances" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "Currency" NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "AdvanceStatus" NOT NULL DEFAULT 'REQUESTED',
    "requested_by" TEXT NOT NULL,
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "paid_by" TEXT,
    "paid_at" DATE,
    "account_id" TEXT,
    "ledger_entry_id" TEXT,
    "recovered" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "salary_advances_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "advance_recoveries" (
    "id" TEXT NOT NULL,
    "advance_id" TEXT NOT NULL,
    "entry_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "advance_recoveries_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "payroll_runs" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "status" "FinancePayrollRunStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "review_note" TEXT,
    "prepared_by" TEXT NOT NULL,
    "finalized_by" TEXT,
    "finalized_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "payroll_entries" (
    "id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "currency" "Currency" NOT NULL,
    "base_salary" DECIMAL(14,2) NOT NULL,
    "allowances" DECIMAL(14,2) NOT NULL,
    "recurring_deductions" DECIMAL(14,2) NOT NULL,
    "additions" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "deductions" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "advance_recovery" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "net_pay" DECIMAL(14,2) NOT NULL,
    "expense_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payroll_entries_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "payroll_entry_items" (
    "id" TEXT NOT NULL,
    "entry_id" TEXT NOT NULL,
    "kind" "PayrollItemKind" NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payroll_entry_items_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "employee_salary_terms_employee_id_effective_from_idx" ON "employee_salary_terms"("employee_id", "effective_from");
-- CreateIndex
CREATE UNIQUE INDEX "salary_advances_business_id_key" ON "salary_advances"("business_id");
-- CreateIndex
CREATE UNIQUE INDEX "salary_advances_ledger_entry_id_key" ON "salary_advances"("ledger_entry_id");
-- CreateIndex
CREATE INDEX "salary_advances_employee_id_status_idx" ON "salary_advances"("employee_id", "status");
-- CreateIndex
CREATE INDEX "advance_recoveries_advance_id_idx" ON "advance_recoveries"("advance_id");
-- CreateIndex
CREATE INDEX "advance_recoveries_entry_id_idx" ON "advance_recoveries"("entry_id");
-- CreateIndex
CREATE UNIQUE INDEX "payroll_runs_business_id_key" ON "payroll_runs"("business_id");
-- CreateIndex
CREATE INDEX "payroll_runs_period_status_idx" ON "payroll_runs"("period", "status");
-- CreateIndex
CREATE UNIQUE INDEX "payroll_entries_expense_id_key" ON "payroll_entries"("expense_id");
-- CreateIndex
CREATE UNIQUE INDEX "payroll_entries_run_id_employee_id_key" ON "payroll_entries"("run_id", "employee_id");
-- CreateIndex
CREATE INDEX "payroll_entry_items_entry_id_active_idx" ON "payroll_entry_items"("entry_id", "active");
-- AddForeignKey
ALTER TABLE "employee_salary_terms" ADD CONSTRAINT "employee_salary_terms_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "salary_advances" ADD CONSTRAINT "salary_advances_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "advance_recoveries" ADD CONSTRAINT "advance_recoveries_advance_id_fkey" FOREIGN KEY ("advance_id") REFERENCES "salary_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "advance_recoveries" ADD CONSTRAINT "advance_recoveries_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "payroll_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "payroll_entry_items" ADD CONSTRAINT "payroll_entry_items_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "payroll_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Payroll: integrity rules Prisma cannot express
ALTER TABLE "employee_salary_terms" ADD CONSTRAINT "employee_salary_terms_amounts" CHECK ("base_salary" > 0 AND "allowances" >= 0 AND "recurring_deductions" >= 0);
ALTER TABLE "salary_advances" ADD CONSTRAINT "salary_advances_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "salary_advances" ADD CONSTRAINT "salary_advances_recovered_within" CHECK ("recovered" >= 0 AND "recovered" <= "amount");
ALTER TABLE "advance_recoveries" ADD CONSTRAINT "advance_recoveries_not_zero" CHECK ("amount" <> 0);
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_amounts" CHECK ("base_salary" >= 0 AND "allowances" >= 0 AND "additions" >= 0 AND "deductions" >= 0 AND "advance_recovery" >= 0);
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_net_matches"
  CHECK ("net_pay" = "base_salary" + "allowances" + "additions" - "deductions" - "advance_recovery" AND "net_pay" >= 0);
ALTER TABLE "payroll_entry_items" ADD CONSTRAINT "payroll_entry_items_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_period_format" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

-- One live run per month (a cancelled run does not count).
CREATE UNIQUE INDEX "payroll_runs_live_unique" ON "payroll_runs"("period") WHERE "status" <> 'CANCELLED';

-- Salary terms and advance recoveries are history: no edits, no deletes.
CREATE TRIGGER employee_salary_terms_append_only BEFORE UPDATE OR DELETE ON "employee_salary_terms"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_append_only();
CREATE TRIGGER advance_recoveries_append_only BEFORE UPDATE OR DELETE ON "advance_recoveries"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_append_only();

-- Advances: never deleted; who, how much and when requested are fixed; status only moves forward.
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
  IF (to_jsonb(NEW) - 'status' - 'approved_by' - 'approved_at' - 'decision_note' - 'paid_by' - 'paid_at' - 'account_id' - 'ledger_entry_id' - 'recovered')
     IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'approved_by' - 'approved_at' - 'decision_note' - 'paid_by' - 'paid_at' - 'account_id' - 'ledger_entry_id' - 'recovered') THEN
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

CREATE TRIGGER salary_advances_guard BEFORE UPDATE ON "salary_advances"
  FOR EACH ROW EXECUTE FUNCTION salary_advances_guard_update();
CREATE TRIGGER salary_advances_no_delete BEFORE DELETE ON "salary_advances"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

-- Runs: never deleted; once finalized only the cancellation may change; cancelled is closed.
CREATE OR REPLACE FUNCTION payroll_runs_guard_update() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled payroll run cannot be changed';
  END IF;
  IF OLD."status" = 'FINALIZED' THEN
    IF NEW."status" NOT IN ('FINALIZED', 'CANCELLED')
       OR (to_jsonb(NEW) - 'status' - 'cancel_reason' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'cancel_reason' - 'updated_at') THEN
      RAISE EXCEPTION 'a finalized payroll run cannot be changed; cancel it instead';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payroll_runs_guard BEFORE UPDATE ON "payroll_runs"
  FOR EACH ROW EXECUTE FUNCTION payroll_runs_guard_update();
CREATE TRIGGER payroll_runs_no_delete BEFORE DELETE ON "payroll_runs"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

-- Entries and their items are frozen once the run is finalized or cancelled, and never deleted.
CREATE OR REPLACE FUNCTION payroll_entries_guard_update() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "payroll_runs" r WHERE r."id" = OLD."run_id" AND r."status" IN ('FINALIZED', 'CANCELLED')) THEN
    RAISE EXCEPTION 'the entries of a finalized or cancelled payroll run are frozen';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION payroll_items_guard_update() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'active') IS DISTINCT FROM (to_jsonb(OLD) - 'active') THEN
    RAISE EXCEPTION 'payroll items are immutable; switch the item off and add a new one';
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

CREATE TRIGGER payroll_entries_guard BEFORE UPDATE ON "payroll_entries"
  FOR EACH ROW EXECUTE FUNCTION payroll_entries_guard_update();
CREATE TRIGGER payroll_entries_no_delete BEFORE DELETE ON "payroll_entries"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();
CREATE TRIGGER payroll_items_guard BEFORE UPDATE ON "payroll_entry_items"
  FOR EACH ROW EXECUTE FUNCTION payroll_items_guard_update();
CREATE TRIGGER payroll_items_no_delete BEFORE DELETE ON "payroll_entry_items"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES
  ('PRN', 1, 'PRN', 4),
  ('ADV', 1, 'ADV', 4)
ON CONFLICT ("entity_type") DO NOTHING;
