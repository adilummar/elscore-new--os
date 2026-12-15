-- Finance accepts a quotation Sales sent, after checking the payment screenshot.
ALTER TABLE "quotations"
  ADD COLUMN "finance_accepted_at" TIMESTAMP(3),
  ADD COLUMN "finance_accepted_by" TEXT;

ALTER TABLE "quotations"
  ADD CONSTRAINT "quotations_finance_accepted_by_fkey"
  FOREIGN KEY ("finance_accepted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
