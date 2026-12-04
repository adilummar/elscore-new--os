-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1;
-- AlterTable
ALTER TABLE "target_credit_ledger" ADD COLUMN     "collection_id" TEXT;
-- AlterTable
ALTER TABLE "payment_submissions" ADD COLUMN     "bill_revision" INTEGER NOT NULL DEFAULT 1;
-- CreateIndex
CREATE UNIQUE INDEX "target_credit_ledger_collection_id_transaction_type_key" ON "target_credit_ledger"("collection_id", "transaction_type");

-- One recurring-tuition bill per student, billing month and product (cancelled bills do not count).
-- A correction edits the same bill; an extra service or subject gets its own product name.
CREATE UNIQUE INDEX "invoices_recurring_bill_unique"
  ON "invoices"("student_id", "billing_month", "product_name")
  WHERE "bill_type" = 'RECURRING_TUITION' AND "status" <> 'VOIDED';

-- Bill and receipt numbers. The seed already creates these on seeded databases; ON CONFLICT keeps
-- their current counters, and migration-only databases (tests, fresh installs) now work too.
INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES
  ('INV', 1, 'INV', 4),
  ('RCT', 1, 'RCT', 4)
ON CONFLICT ("entity_type") DO NOTHING;
