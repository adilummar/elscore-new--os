-- Send to Finance: Finance sees only the quotations Sales has sent.
ALTER TABLE "quotations"
  ADD COLUMN "sent_to_finance_at" TIMESTAMP(3),
  ADD COLUMN "sent_to_finance_by" TEXT,
  ADD COLUMN "payment_screenshot_shared" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "quotations"
  ADD CONSTRAINT "quotations_sent_to_finance_by_fkey"
  FOREIGN KEY ("sent_to_finance_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
