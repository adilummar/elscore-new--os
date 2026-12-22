-- Quotation to payment flow (owner decision 2026-12-22): sending a quotation creates its bill and payment,
-- and verifying that payment accepts the quotation.

ALTER TABLE "quotations"
  ADD COLUMN "finance_decision" VARCHAR(20),
  ADD COLUMN "finance_decision_reason" TEXT,
  ADD COLUMN "finance_decision_at" TIMESTAMP(3),
  ADD CONSTRAINT "quotations_finance_decision_check"
    CHECK ("finance_decision" IS NULL OR "finance_decision" IN ('RETURNED', 'REJECTED', 'WITHDRAWN', 'RESEND'));

ALTER TABLE "invoices" ADD COLUMN "quotation_id" TEXT;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_quotation_id_fkey"
  FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- One quotation never has two live bills, whatever the application does.
CREATE UNIQUE INDEX "invoices_one_live_per_quotation" ON "invoices"("quotation_id") WHERE "status" <> 'VOIDED';

ALTER TABLE "payment_submissions"
  ADD COLUMN "extra_received" DECIMAL(14,2),
  ADD CONSTRAINT "payment_submissions_extra_positive" CHECK ("extra_received" IS NULL OR "extra_received" > 0);
-- Adding the column with a default does not fire the row triggers, so verified rows stay untouched.
ALTER TABLE "payment_submissions" ADD COLUMN "pending_since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Quotations still waiting for the old Accept step carry no payment details: they go back to the sender.
-- Accepted ones stay accepted.
UPDATE "quotations"
SET "sent_to_finance_at" = NULL,
    "sent_to_finance_by" = NULL,
    "payment_screenshot_shared" = false,
    "finance_decision" = 'RESEND',
    "finance_decision_reason" = 'Sending now includes the payment details. Add them and send it again.',
    "finance_decision_at" = CURRENT_TIMESTAMP
WHERE "sent_to_finance_at" IS NOT NULL AND "finance_accepted_at" IS NULL;
