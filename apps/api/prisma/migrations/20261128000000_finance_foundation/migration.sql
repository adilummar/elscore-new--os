-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('AED', 'INR');

-- CreateEnum
CREATE TYPE "FinanceAccountType" AS ENUM ('BANK', 'CASH');

-- CreateEnum
CREATE TYPE "FinanceAccountStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "LedgerDirection" AS ENUM ('MONEY_IN', 'MONEY_OUT');

-- CreateEnum
CREATE TYPE "LedgerSourceModule" AS ENUM ('INCOME', 'EXPENSE', 'TUTOR_PAYMENT', 'PAYROLL', 'SALARY_ADVANCE', 'REFUND', 'TRANSFER', 'DIRECT', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "LedgerEntryStatus" AS ENUM ('POSTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('UNMATCHED', 'MATCHED', 'DIFFERENCE', 'RECONCILED');

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('PENDING_CONFIRMATION', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BillSourceDepartment" AS ENUM ('SALES', 'ACADEMICS');

-- CreateEnum
CREATE TYPE "BillType" AS ENUM ('NEW_SALE', 'RECURRING_TUITION');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'RETURNED', 'REJECTED');

-- CreateEnum
CREATE TYPE "CollectionStatus" AS ENUM ('POSTED', 'REVERSED');

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "bill_type" "BillType",
ADD COLUMN     "billing_month" DATE,
ADD COLUMN     "currency" "Currency" NOT NULL DEFAULT 'AED',
ADD COLUMN     "due_date" DATE,
ADD COLUMN     "hours_purchased" DECIMAL(10,2),
ADD COLUMN     "product_name" TEXT,
ADD COLUMN     "source_department" "BillSourceDepartment";

-- AlterTable
ALTER TABLE "receipts" ADD COLUMN     "collection_id" TEXT;

-- CreateTable
CREATE TABLE "finance_accounts" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "FinanceAccountType" NOT NULL,
    "institution" TEXT,
    "country" TEXT,
    "currency" "Currency" NOT NULL,
    "status" "FinanceAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "opening_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "opening_balance_date" DATE NOT NULL,
    "closed_at" TIMESTAMP(3),
    "closing_balance" DECIMAL(14,2),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finance_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "direction" "LedgerDirection" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "Currency" NOT NULL,
    "entry_date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "source_module" "LedgerSourceModule" NOT NULL,
    "source_record_type" TEXT,
    "source_record_id" TEXT,
    "category" TEXT,
    "payment_method" TEXT,
    "bank_reference" TEXT,
    "evidence_ref" TEXT,
    "status" "LedgerEntryStatus" NOT NULL DEFAULT 'POSTED',
    "reverses_entry_id" TEXT,
    "reversal_reason" TEXT,
    "transfer_id" TEXT,
    "reconciliation" "ReconciliationStatus" NOT NULL DEFAULT 'UNMATCHED',
    "idempotency_key" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fund_transfers" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "source_account_id" TEXT NOT NULL,
    "destination_account_id" TEXT NOT NULL,
    "amount_sent" DECIMAL(14,2) NOT NULL,
    "amount_received" DECIMAL(14,2) NOT NULL,
    "exchange_rate" DECIMAL(18,8),
    "charges_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reference" TEXT,
    "status" "TransferStatus" NOT NULL DEFAULT 'PENDING_CONFIRMATION',
    "transfer_date" DATE NOT NULL,
    "approved_by" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "fund_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exchange_rates" (
    "id" TEXT NOT NULL,
    "from_currency" "Currency" NOT NULL,
    "to_currency" "Currency" NOT NULL,
    "rate" DECIMAL(18,8) NOT NULL,
    "rate_date" DATE NOT NULL,
    "entered_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_submissions" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "submitted_by" TEXT NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "currency" "Currency" NOT NULL,
    "amount_received" DECIMAL(14,2) NOT NULL,
    "payment_date" DATE NOT NULL,
    "payment_method" TEXT NOT NULL,
    "transaction_reference" TEXT,
    "evidence_url" TEXT,
    "verification" "VerificationStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "verified_by" TEXT,
    "verified_at" TIMESTAMP(3),
    "verification_note" TEXT,
    "idempotency_key" TEXT NOT NULL,

    CONSTRAINT "payment_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "ledger_entry_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "Currency" NOT NULL,
    "collected_at" DATE NOT NULL,
    "status" "CollectionStatus" NOT NULL DEFAULT 'POSTED',
    "reverses_id" TEXT,
    "verified_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "finance_accounts_business_id_key" ON "finance_accounts"("business_id");

-- CreateIndex
CREATE INDEX "finance_accounts_status_currency_idx" ON "finance_accounts"("status", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_business_id_key" ON "ledger_entries"("business_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_reverses_entry_id_key" ON "ledger_entries"("reverses_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_idempotency_key_key" ON "ledger_entries"("idempotency_key");

-- CreateIndex
CREATE INDEX "ledger_entries_account_id_entry_date_idx" ON "ledger_entries"("account_id", "entry_date");

-- CreateIndex
CREATE INDEX "ledger_entries_source_module_source_record_type_source_reco_idx" ON "ledger_entries"("source_module", "source_record_type", "source_record_id");

-- CreateIndex
CREATE INDEX "ledger_entries_transfer_id_idx" ON "ledger_entries"("transfer_id");

-- CreateIndex
CREATE UNIQUE INDEX "fund_transfers_business_id_key" ON "fund_transfers"("business_id");

-- CreateIndex
CREATE INDEX "fund_transfers_status_idx" ON "fund_transfers"("status");

-- CreateIndex
CREATE UNIQUE INDEX "exchange_rates_from_currency_to_currency_rate_date_key" ON "exchange_rates"("from_currency", "to_currency", "rate_date");

-- CreateIndex
CREATE UNIQUE INDEX "payment_submissions_business_id_key" ON "payment_submissions"("business_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_submissions_idempotency_key_key" ON "payment_submissions"("idempotency_key");

-- CreateIndex
CREATE INDEX "payment_submissions_verification_submitted_at_idx" ON "payment_submissions"("verification", "submitted_at");

-- CreateIndex
CREATE INDEX "payment_submissions_invoice_id_idx" ON "payment_submissions"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_business_id_key" ON "collections"("business_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_submission_id_key" ON "collections"("submission_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_ledger_entry_id_key" ON "collections"("ledger_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_reverses_id_key" ON "collections"("reverses_id");

-- CreateIndex
CREATE INDEX "collections_invoice_id_idx" ON "collections"("invoice_id");

-- CreateIndex
CREATE INDEX "collections_student_id_idx" ON "collections"("student_id");

-- CreateIndex
CREATE INDEX "collections_account_id_collected_at_idx" ON "collections"("account_id", "collected_at");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_collection_id_key" ON "receipts"("collection_id");

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reverses_entry_id_fkey" FOREIGN KEY ("reverses_entry_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "fund_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_source_account_id_fkey" FOREIGN KEY ("source_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_destination_account_id_fkey" FOREIGN KEY ("destination_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "payment_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_ledger_entry_id_fkey" FOREIGN KEY ("ledger_entry_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- Finance foundation: integrity rules the Prisma schema cannot express
-- =============================================================================

ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "collections" ADD CONSTRAINT "collections_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_amount_positive" CHECK ("amount_received" > 0);
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_distinct_accounts" CHECK ("source_account_id" <> "destination_account_id");
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_amounts_positive" CHECK ("amount_sent" > 0 AND "amount_received" > 0);
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_rate_positive" CHECK ("rate" > 0);
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_distinct_currencies" CHECK ("from_currency" <> "to_currency");

-- Ledger is append-only: no deletes; only status and reconciliation may change.
CREATE OR REPLACE FUNCTION finance_guard_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION '% rows cannot be deleted; post a reversal instead', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION ledger_entries_guard_update() RETURNS trigger AS $$
BEGIN
  IF NEW."account_id" IS DISTINCT FROM OLD."account_id"
     OR NEW."direction" IS DISTINCT FROM OLD."direction"
     OR NEW."amount" IS DISTINCT FROM OLD."amount"
     OR NEW."currency" IS DISTINCT FROM OLD."currency"
     OR NEW."entry_date" IS DISTINCT FROM OLD."entry_date"
     OR NEW."source_module" IS DISTINCT FROM OLD."source_module"
     OR NEW."source_record_id" IS DISTINCT FROM OLD."source_record_id"
     OR NEW."reverses_entry_id" IS DISTINCT FROM OLD."reverses_entry_id"
     OR NEW."idempotency_key" IS DISTINCT FROM OLD."idempotency_key" THEN
    RAISE EXCEPTION 'ledger_entries are immutable; post a reversal instead';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entries_no_delete BEFORE DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();
CREATE TRIGGER ledger_entries_no_edit BEFORE UPDATE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION ledger_entries_guard_update();
CREATE TRIGGER collections_no_delete BEFORE DELETE ON "collections"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();
CREATE TRIGGER finance_accounts_no_delete BEFORE DELETE ON "finance_accounts"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

-- Business ID sequences used by the new finance records
INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES
  ('FAC', 1, 'FAC', 4),
  ('LDG', 1, 'LDG', 6),
  ('TRF', 1, 'TRF', 4),
  ('SUB', 1, 'SUB', 4),
  ('COL', 1, 'COL', 4)
ON CONFLICT ("entity_type") DO NOTHING;
