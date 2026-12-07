-- Exchange rates become append-only so reports can be reproduced.
-- A correction is a new row for the same date; the newest row wins, and a report can ask
-- for "rates as known at" an earlier time.

-- DropIndex
DROP INDEX "exchange_rates_from_currency_to_currency_rate_date_key";

-- CreateIndex
CREATE INDEX "exchange_rates_from_currency_to_currency_rate_date_created__idx" ON "exchange_rates"("from_currency", "to_currency", "rate_date", "created_at");

-- Rates are history: never edited or deleted.
CREATE OR REPLACE FUNCTION exchange_rates_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'exchange rates are history; enter a new rate to correct one';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER exchange_rates_no_edit BEFORE UPDATE OR DELETE ON "exchange_rates"
  FOR EACH ROW EXECUTE FUNCTION exchange_rates_guard();
