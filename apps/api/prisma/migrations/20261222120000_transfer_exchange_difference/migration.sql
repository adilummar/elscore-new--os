-- Realised exchange gain/loss on cross-currency transfers, against the recorded rate for the
-- transfer date (client document Module 9). Reported apart from income and expenses.
ALTER TABLE "fund_transfers"
  ADD COLUMN "reference_rate" DECIMAL(18,8),
  ADD COLUMN "reference_rate_date" DATE,
  ADD COLUMN "exchange_difference" DECIMAL(14,2);
