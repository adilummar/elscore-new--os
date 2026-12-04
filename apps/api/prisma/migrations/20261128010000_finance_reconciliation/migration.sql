-- CreateEnum
CREATE TYPE "StatementStatus" AS ENUM ('IN_PROGRESS', 'PENDING_REVIEW', 'CLOSED');

-- CreateEnum
CREATE TYPE "StatementLineMatch" AS ENUM ('UNMATCHED', 'MATCHED', 'DIFFERENCE');

-- CreateTable
CREATE TABLE "bank_statements" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "opening_balance" DECIMAL(14,2) NOT NULL,
    "closing_balance" DECIMAL(14,2) NOT NULL,
    "status" "StatementStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "imported_by" TEXT NOT NULL,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "prepared_by" TEXT,
    "prepared_at" TIMESTAMP(3),
    "reviewed_by" TEXT,
    "closed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "system_balance_at_close" DECIMAL(14,2),

    CONSTRAINT "bank_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statement_lines" (
    "id" TEXT NOT NULL,
    "statement_id" TEXT NOT NULL,
    "row_number" INTEGER NOT NULL,
    "line_date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "direction" "LedgerDirection" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "match_status" "StatementLineMatch" NOT NULL DEFAULT 'UNMATCHED',
    "matched_entry_id" TEXT,
    "matched_by" TEXT,
    "matched_at" TIMESTAMP(3),
    "note" TEXT,

    CONSTRAINT "statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bank_statements_business_id_key" ON "bank_statements"("business_id");

-- CreateIndex
CREATE INDEX "bank_statements_account_id_period_end_idx" ON "bank_statements"("account_id", "period_end");

-- CreateIndex
CREATE UNIQUE INDEX "statement_lines_matched_entry_id_key" ON "statement_lines"("matched_entry_id");

-- CreateIndex
CREATE INDEX "statement_lines_statement_id_match_status_idx" ON "statement_lines"("statement_id", "match_status");

-- CreateIndex
CREATE UNIQUE INDEX "statement_lines_statement_id_row_number_key" ON "statement_lines"("statement_id", "row_number");

-- AddForeignKey
ALTER TABLE "bank_statements" ADD CONSTRAINT "bank_statements_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_lines" ADD CONSTRAINT "statement_lines_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "bank_statements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_lines" ADD CONSTRAINT "statement_lines_matched_entry_id_fkey" FOREIGN KEY ("matched_entry_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Reconciliation integrity rules
ALTER TABLE "bank_statements" ADD CONSTRAINT "bank_statements_period_order" CHECK ("period_start" <= "period_end");
ALTER TABLE "statement_lines" ADD CONSTRAINT "statement_lines_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "statement_lines" ADD CONSTRAINT "statement_lines_match_consistent"
  CHECK (("match_status" = 'MATCHED') = ("matched_entry_id" IS NOT NULL));

-- Statements and lines are history: never deleted (reuses the finance guard function).
CREATE TRIGGER bank_statements_no_delete BEFORE DELETE ON "bank_statements"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();
CREATE TRIGGER statement_lines_no_delete BEFORE DELETE ON "statement_lines"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

-- A closed statement and its lines can no longer change.
CREATE OR REPLACE FUNCTION statement_guard_closed() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'CLOSED' THEN
    RAISE EXCEPTION 'A closed bank statement cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION statement_line_guard_closed() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "bank_statements" s WHERE s."id" = OLD."statement_id" AND s."status" = 'CLOSED') THEN
    RAISE EXCEPTION 'Lines of a closed bank statement cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER bank_statements_closed_lock BEFORE UPDATE ON "bank_statements"
  FOR EACH ROW EXECUTE FUNCTION statement_guard_closed();
CREATE TRIGGER statement_lines_closed_lock BEFORE UPDATE ON "statement_lines"
  FOR EACH ROW EXECUTE FUNCTION statement_line_guard_closed();

INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES
  ('STM', 1, 'STM', 4)
ON CONFLICT ("entity_type") DO NOTHING;
