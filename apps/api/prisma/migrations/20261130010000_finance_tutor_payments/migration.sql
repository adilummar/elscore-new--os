-- CreateEnum
CREATE TYPE "TutorStatementStatus" AS ENUM ('PENDING_REVIEW', 'RETURNED', 'FINALIZED', 'CANCELLED');
-- CreateEnum
CREATE TYPE "TutorLineIssue" AS ENUM ('NONE', 'NO_RATE', 'LATE_UPDATE', 'CANCELLED_SESSION');
-- CreateTable
CREATE TABLE "tutor_payment_statements" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "tutor_user_id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "currency" "Currency" NOT NULL,
    "status" "TutorStatementStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "eligible_hours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "eligible_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "adjustment_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "adjustment_note" TEXT,
    "total_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "review_note" TEXT,
    "prepared_by" TEXT NOT NULL,
    "finalized_by" TEXT,
    "finalized_at" TIMESTAMP(3),
    "expense_id" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tutor_payment_statements_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "tutor_payment_lines" (
    "id" TEXT NOT NULL,
    "statement_id" TEXT NOT NULL,
    "class_record_id" TEXT NOT NULL,
    "class_date" TIMESTAMP(3) NOT NULL,
    "hours" DECIMAL(8,2) NOT NULL,
    "rate" DECIMAL(10,2),
    "amount" DECIMAL(14,2) NOT NULL,
    "issue" "TutorLineIssue" NOT NULL DEFAULT 'NONE',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tutor_payment_lines_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "tutor_payment_statements_business_id_key" ON "tutor_payment_statements"("business_id");
-- CreateIndex
CREATE UNIQUE INDEX "tutor_payment_statements_expense_id_key" ON "tutor_payment_statements"("expense_id");
-- CreateIndex
CREATE INDEX "tutor_payment_statements_period_status_idx" ON "tutor_payment_statements"("period", "status");
-- CreateIndex
CREATE INDEX "tutor_payment_statements_tutor_user_id_idx" ON "tutor_payment_statements"("tutor_user_id");
-- CreateIndex
CREATE INDEX "tutor_payment_lines_statement_id_active_idx" ON "tutor_payment_lines"("statement_id", "active");
-- AddForeignKey
ALTER TABLE "tutor_payment_lines" ADD CONSTRAINT "tutor_payment_lines_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "tutor_payment_statements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "tutor_payment_lines" ADD CONSTRAINT "tutor_payment_lines_class_record_id_fkey" FOREIGN KEY ("class_record_id") REFERENCES "tutor_class_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Tutor payments: integrity rules Prisma cannot express
ALTER TABLE "tutor_payment_statements" ADD CONSTRAINT "tutor_payment_statements_period_format"
  CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "tutor_payment_statements" ADD CONSTRAINT "tutor_payment_statements_total_matches"
  CHECK ("total_amount" = "eligible_amount" + "adjustment_amount");
ALTER TABLE "tutor_payment_lines" ADD CONSTRAINT "tutor_payment_lines_amount_not_negative" CHECK ("amount" >= 0 AND "hours" >= 0);

-- One live statement per tutor, month and currency (cancelled ones do not count).
CREATE UNIQUE INDEX "tutor_payment_statements_live_unique"
  ON "tutor_payment_statements"("tutor_user_id", "period", "currency")
  WHERE "status" <> 'CANCELLED';

-- A class can sit on only one live statement at a time.
CREATE UNIQUE INDEX "tutor_payment_lines_class_live_unique"
  ON "tutor_payment_lines"("class_record_id")
  WHERE "active";

-- Statements are never deleted. Once finalized only the cancellation may change; a cancelled one is closed.
CREATE OR REPLACE FUNCTION tutor_statements_guard_update() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled tutor payment statement cannot be changed';
  END IF;
  IF OLD."status" = 'FINALIZED' THEN
    IF NEW."status" NOT IN ('FINALIZED', 'CANCELLED')
       OR (to_jsonb(NEW) - 'status' - 'cancel_reason' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'cancel_reason' - 'updated_at') THEN
      RAISE EXCEPTION 'a finalized tutor payment statement cannot be changed; cancel it instead';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tutor_statements_no_edit_after_final BEFORE UPDATE ON "tutor_payment_statements"
  FOR EACH ROW EXECUTE FUNCTION tutor_statements_guard_update();
CREATE TRIGGER tutor_statements_no_delete BEFORE DELETE ON "tutor_payment_statements"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

-- Lines are history: never deleted, only switched off, and not while their statement is finalized.
CREATE OR REPLACE FUNCTION tutor_lines_guard_update() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'active') IS DISTINCT FROM (to_jsonb(OLD) - 'active') THEN
    RAISE EXCEPTION 'tutor payment lines are immutable; refresh the statement instead';
  END IF;
  IF NEW."active" IS DISTINCT FROM OLD."active"
     AND EXISTS (SELECT 1 FROM "tutor_payment_statements" s WHERE s."id" = OLD."statement_id" AND s."status" = 'FINALIZED') THEN
    RAISE EXCEPTION 'the lines of a finalized statement are frozen';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tutor_lines_no_edit BEFORE UPDATE ON "tutor_payment_lines"
  FOR EACH ROW EXECUTE FUNCTION tutor_lines_guard_update();
CREATE TRIGGER tutor_lines_no_delete BEFORE DELETE ON "tutor_payment_lines"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES
  ('TPS', 1, 'TPS', 4)
ON CONFLICT ("entity_type") DO NOTHING;
