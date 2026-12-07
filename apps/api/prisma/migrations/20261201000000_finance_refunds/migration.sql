-- CreateEnum
CREATE TYPE "CollectionRefundStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "ExpenseCategory" ADD VALUE 'REFUNDS';

-- CreateTable
CREATE TABLE "collection_refunds" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "collection_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "Currency" NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "CollectionRefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "requested_by" TEXT NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "expense_id" TEXT,

    CONSTRAINT "collection_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "collection_refunds_business_id_key" ON "collection_refunds"("business_id");

-- CreateIndex
CREATE UNIQUE INDEX "collection_refunds_expense_id_key" ON "collection_refunds"("expense_id");

-- CreateIndex
CREATE INDEX "collection_refunds_collection_id_idx" ON "collection_refunds"("collection_id");

-- CreateIndex
CREATE INDEX "collection_refunds_status_requested_at_idx" ON "collection_refunds"("status", "requested_at");

-- AddForeignKey
ALTER TABLE "collection_refunds" ADD CONSTRAINT "collection_refunds_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_refunds" ADD CONSTRAINT "collection_refunds_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "collection_refunds" ADD CONSTRAINT "collection_refunds_amount_positive" CHECK ("amount" > 0);

-- Decided refunds are history. A request can only move forward once: to approved (with its expense), rejected or cancelled.
CREATE OR REPLACE FUNCTION collection_refunds_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'collection_refunds rows cannot be deleted';
  END IF;
  IF OLD.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'a decided refund cannot be changed';
  END IF;
  IF NEW.collection_id <> OLD.collection_id OR NEW.amount <> OLD.amount OR NEW.currency <> OLD.currency OR NEW.requested_by <> OLD.requested_by OR NEW.business_id <> OLD.business_id THEN
    RAISE EXCEPTION 'the refund request itself is immutable';
  END IF;
  IF NEW.status = 'APPROVED' AND (NEW.expense_id IS NULL OR NEW.decided_by IS NULL OR NEW.decided_by = NEW.requested_by) THEN
    RAISE EXCEPTION 'a refund needs its expense and a different approver';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER collection_refunds_guard_trg
  BEFORE UPDATE OR DELETE ON "collection_refunds"
  FOR EACH ROW EXECUTE FUNCTION collection_refunds_guard();

INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES
  ('RFD', 1, 'RFD', 4)
ON CONFLICT DO NOTHING;
