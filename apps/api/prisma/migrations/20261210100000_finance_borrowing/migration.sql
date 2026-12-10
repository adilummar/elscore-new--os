-- Borrowing & Lending (no interest). Money the company borrowed or lent: a liability or an asset,
-- never income or an expense. See docs/finance/BORROWING_PLAN.md.

-- AlterEnum
ALTER TYPE "LedgerSourceModule" ADD VALUE 'BORROWING';

-- CreateEnum
CREATE TYPE "BorrowingDirection" AS ENUM ('BORROWED', 'LENT');

-- CreateEnum
CREATE TYPE "BorrowingStatus" AS ENUM ('OPEN', 'SETTLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BorrowingMovementKind" AS ENUM ('START', 'REPAYMENT');

-- CreateEnum
CREATE TYPE "BorrowingMovementStatus" AS ENUM ('POSTED', 'REVERSED');

-- CreateTable
CREATE TABLE "borrowings" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "direction" "BorrowingDirection" NOT NULL,
    "party_name" TEXT NOT NULL,
    "party_contact" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "Currency" NOT NULL,
    "start_date" DATE NOT NULL,
    "expected_return_date" DATE,
    "is_opening_balance" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "evidence_ref" TEXT,
    "status" "BorrowingStatus" NOT NULL DEFAULT 'OPEN',
    "idempotency_key" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "borrowings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "borrowing_movements" (
    "id" TEXT NOT NULL,
    "borrowing_id" TEXT NOT NULL,
    "kind" "BorrowingMovementKind" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "movement_date" DATE NOT NULL,
    "account_id" TEXT,
    "ledger_entry_id" TEXT,
    "payment_method" TEXT,
    "reference" TEXT,
    "note" TEXT,
    "status" "BorrowingMovementStatus" NOT NULL DEFAULT 'POSTED',
    "reversed_by" TEXT,
    "reversed_at" TIMESTAMP(3),
    "reversal_reason" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "borrowing_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "borrowings_business_id_key" ON "borrowings"("business_id");

-- CreateIndex
CREATE UNIQUE INDEX "borrowings_idempotency_key_key" ON "borrowings"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "borrowing_movements_idempotency_key_key" ON "borrowing_movements"("idempotency_key");

-- CreateIndex
CREATE INDEX "borrowings_direction_status_idx" ON "borrowings"("direction", "status");

-- CreateIndex
CREATE INDEX "borrowings_status_expected_return_date_idx" ON "borrowings"("status", "expected_return_date");

-- CreateIndex
CREATE UNIQUE INDEX "borrowing_movements_ledger_entry_id_key" ON "borrowing_movements"("ledger_entry_id");

-- CreateIndex
CREATE INDEX "borrowing_movements_borrowing_id_status_idx" ON "borrowing_movements"("borrowing_id", "status");

-- CreateIndex
CREATE INDEX "borrowing_movements_account_id_idx" ON "borrowing_movements"("account_id");

-- AddForeignKey
ALTER TABLE "borrowing_movements" ADD CONSTRAINT "borrowing_movements_borrowing_id_fkey" FOREIGN KEY ("borrowing_id") REFERENCES "borrowings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "borrowing_movements" ADD CONSTRAINT "borrowing_movements_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "borrowing_movements" ADD CONSTRAINT "borrowing_movements_ledger_entry_id_fkey" FOREIGN KEY ("ledger_entry_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Rules the database keeps even if the application has a bug ─────────────

ALTER TABLE "borrowings" ADD CONSTRAINT "borrowings_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "borrowings" ADD CONSTRAINT "borrowings_party_name_present" CHECK (length(btrim("party_name")) > 0);
ALTER TABLE "borrowing_movements" ADD CONSTRAINT "borrowing_movements_amount_positive" CHECK ("amount" > 0);
-- Money that moved always has an account and a ledger entry; only an opening balance START has neither.
ALTER TABLE "borrowing_movements" ADD CONSTRAINT "borrowing_movements_account_and_ledger_together"
  CHECK (("account_id" IS NULL) = ("ledger_entry_id" IS NULL));
ALTER TABLE "borrowing_movements" ADD CONSTRAINT "borrowing_movements_repayment_has_account"
  CHECK ("kind" = 'START' OR "account_id" IS NOT NULL);

-- One START per borrowing.
CREATE UNIQUE INDEX "borrowing_movements_one_start" ON "borrowing_movements"("borrowing_id") WHERE "kind" = 'START';

-- The terms of a borrowing are history. Only the status, expected return date, contact, notes and proof may change.
CREATE OR REPLACE FUNCTION borrowings_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'borrowings rows cannot be deleted';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.direction <> OLD.direction OR NEW.party_name <> OLD.party_name
     OR NEW.amount <> OLD.amount OR NEW.currency <> OLD.currency OR NEW.start_date <> OLD.start_date
     OR NEW.is_opening_balance <> OLD.is_opening_balance OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'the terms of a borrowing cannot be changed';
  END IF;
  IF OLD.status = 'CANCELLED' AND NEW.status <> 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled borrowing cannot be reopened';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER borrowings_guard_trg
  BEFORE UPDATE OR DELETE ON "borrowings"
  FOR EACH ROW EXECUTE FUNCTION borrowings_guard();

-- Movements are append-only: a POSTED movement may only become REVERSED (with who, when and why).
-- New movements are checked against the borrowing: a repayment can never be more than what is still owed.
CREATE OR REPLACE FUNCTION borrowing_movements_guard() RETURNS trigger AS $$
DECLARE
  b RECORD;
  started NUMERIC;
  repaid NUMERIC;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'borrowing_movements rows cannot be deleted';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'POSTED' THEN
      RAISE EXCEPTION 'a new movement must be POSTED';
    END IF;
    -- Lock the borrowing so two repayments are checked one after the other.
    SELECT * INTO b FROM borrowings WHERE id = NEW.borrowing_id FOR UPDATE;
    IF NEW.kind = 'START' THEN
      IF NEW.amount <> b.amount THEN
        RAISE EXCEPTION 'the start movement must equal the borrowing amount';
      END IF;
      IF b.is_opening_balance AND NEW.account_id IS NOT NULL THEN
        RAISE EXCEPTION 'an opening balance moves no money, so it has no account';
      END IF;
      IF NOT b.is_opening_balance AND NEW.account_id IS NULL THEN
        RAISE EXCEPTION 'money that moved needs an account';
      END IF;
      RETURN NEW;
    END IF;
    IF b.status <> 'OPEN' THEN
      RAISE EXCEPTION 'repayments can only be recorded on an open borrowing';
    END IF;
    SELECT COALESCE(SUM(amount) FILTER (WHERE kind = 'START'), 0),
           COALESCE(SUM(amount) FILTER (WHERE kind = 'REPAYMENT'), 0)
      INTO started, repaid
      FROM borrowing_movements WHERE borrowing_id = NEW.borrowing_id AND status = 'POSTED';
    IF repaid + NEW.amount > started THEN
      RAISE EXCEPTION 'a repayment cannot be more than what is still owed';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF OLD.status <> 'POSTED' OR NEW.status <> 'REVERSED' THEN
    RAISE EXCEPTION 'a movement can only change from POSTED to REVERSED';
  END IF;
  IF NEW.borrowing_id <> OLD.borrowing_id OR NEW.kind <> OLD.kind OR NEW.amount <> OLD.amount
     OR NEW.movement_date <> OLD.movement_date OR NEW.account_id IS DISTINCT FROM OLD.account_id
     OR NEW.ledger_entry_id IS DISTINCT FROM OLD.ledger_entry_id OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
     OR NEW.reference IS DISTINCT FROM OLD.reference OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.idempotency_key <> OLD.idempotency_key
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a movement cannot be edited, only reversed';
  END IF;
  IF NEW.reversed_by IS NULL OR NEW.reversed_at IS NULL OR NEW.reversal_reason IS NULL OR length(btrim(NEW.reversal_reason)) = 0 THEN
    RAISE EXCEPTION 'a reversal needs who, when and why';
  END IF;
  IF OLD.kind = 'START' AND EXISTS (
    SELECT 1 FROM borrowing_movements WHERE borrowing_id = OLD.borrowing_id AND kind = 'REPAYMENT' AND status = 'POSTED'
  ) THEN
    RAISE EXCEPTION 'reverse the repayments before reversing the start';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER borrowing_movements_guard_trg
  BEFORE INSERT OR UPDATE OR DELETE ON "borrowing_movements"
  FOR EACH ROW EXECUTE FUNCTION borrowing_movements_guard();

INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES
  ('BRW', 1, 'BRW', 4)
ON CONFLICT DO NOTHING;
