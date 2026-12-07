-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('SALARIES', 'TUTOR_PAYMENTS', 'MARKETING', 'SOFTWARE', 'OFFICE', 'OPERATIONAL', 'OTHER');
-- CreateEnum
CREATE TYPE "ExpenseDepartment" AS ENUM ('MARKETING', 'SALES', 'ACADEMICS', 'HR', 'ADMINISTRATION');
-- CreateEnum
CREATE TYPE "ExpenseSource" AS ENUM ('FINANCE', 'HR', 'ACADEMICS', 'MARKETING', 'ADMINISTRATION');
-- CreateEnum
CREATE TYPE "OutgoingPaymentStatus" AS ENUM ('POSTED', 'REVERSED');
-- CreateTable
CREATE TABLE "expenses" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "expense_date" DATE NOT NULL,
    "department" "ExpenseDepartment" NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "payee_name" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "Currency" NOT NULL,
    "source_module" "ExpenseSource" NOT NULL DEFAULT 'FINANCE',
    "source_reference" TEXT,
    "evidence_url" TEXT,
    "verification" "VerificationStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "verification_note" TEXT,
    "verified_by" TEXT,
    "verified_at" TIMESTAMP(3),
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "amount_paid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "expense_payments" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "expense_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "ledger_entry_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "Currency" NOT NULL,
    "paid_at" DATE NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "status" "OutgoingPaymentStatus" NOT NULL DEFAULT 'POSTED',
    "reversed_by" TEXT,
    "reversed_at" TIMESTAMP(3),
    "reverse_reason" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "expense_payments_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "expenses_business_id_key" ON "expenses"("business_id");
-- CreateIndex
CREATE INDEX "expenses_verification_expense_date_idx" ON "expenses"("verification", "expense_date");
-- CreateIndex
CREATE INDEX "expenses_department_category_idx" ON "expenses"("department", "category");
-- CreateIndex
CREATE UNIQUE INDEX "expenses_source_module_source_reference_key" ON "expenses"("source_module", "source_reference");
-- CreateIndex
CREATE UNIQUE INDEX "expense_payments_business_id_key" ON "expense_payments"("business_id");
-- CreateIndex
CREATE UNIQUE INDEX "expense_payments_ledger_entry_id_key" ON "expense_payments"("ledger_entry_id");
-- CreateIndex
CREATE INDEX "expense_payments_expense_id_idx" ON "expense_payments"("expense_id");
-- CreateIndex
CREATE INDEX "expense_payments_account_id_paid_at_idx" ON "expense_payments"("account_id", "paid_at");
-- AddForeignKey
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Expenses: integrity rules Prisma cannot express
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_within_amount" CHECK ("amount_paid" >= 0 AND "amount_paid" <= "amount");
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_amount_positive" CHECK ("amount" > 0);

-- Expenses are never deleted. A rejected expense is closed. A verified expense can only receive
-- payments, an approval, or a cancellation; its amount, payee and category are frozen.
CREATE OR REPLACE FUNCTION expenses_guard_update() RETURNS trigger AS $$
BEGIN
  IF OLD."verification" = 'REJECTED' THEN
    RAISE EXCEPTION 'a rejected expense cannot be changed';
  END IF;
  IF OLD."verification" = 'VERIFIED' THEN
    IF (to_jsonb(NEW) - 'amount_paid' - 'approved_by' - 'approved_at' - 'cancelled_at' - 'cancel_reason' - 'updated_at')
       IS DISTINCT FROM
       (to_jsonb(OLD) - 'amount_paid' - 'approved_by' - 'approved_at' - 'cancelled_at' - 'cancel_reason' - 'updated_at') THEN
      RAISE EXCEPTION 'a verified expense cannot be changed; record a payment or cancel it';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER expenses_no_edit_after_review BEFORE UPDATE ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION expenses_guard_update();
CREATE TRIGGER expenses_no_delete BEFORE DELETE ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

-- Payments out are history: only POSTED -> REVERSED (with who, when and why) may change.
CREATE OR REPLACE FUNCTION expense_payments_guard_update() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'status' - 'reversed_by' - 'reversed_at' - 'reverse_reason')
     IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'reversed_by' - 'reversed_at' - 'reverse_reason') THEN
    RAISE EXCEPTION 'expense payments are immutable; reverse the payment instead';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (OLD."status" = 'POSTED' AND NEW."status" = 'REVERSED') THEN
    RAISE EXCEPTION 'expense payment status can only change from POSTED to REVERSED';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER expense_payments_no_edit BEFORE UPDATE ON "expense_payments"
  FOR EACH ROW EXECUTE FUNCTION expense_payments_guard_update();
CREATE TRIGGER expense_payments_no_delete BEFORE DELETE ON "expense_payments"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES
  ('EXP', 1, 'EXP', 4),
  ('EPY', 1, 'EPY', 4)
ON CONFLICT ("entity_type") DO NOTHING;
