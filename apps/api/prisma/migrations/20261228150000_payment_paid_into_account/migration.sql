-- The bank or cash account the submitter says the parent paid into (owner request 2026-12-28). Empty on older payments.
-- Finance still confirms the account when verifying; only that posts money.
ALTER TABLE "payment_submissions"
  ADD COLUMN "paid_into_account_id" TEXT,
  ADD CONSTRAINT "payment_submissions_paid_into_account_id_fkey"
    FOREIGN KEY ("paid_into_account_id") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
