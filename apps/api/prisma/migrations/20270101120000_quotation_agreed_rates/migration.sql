-- The system remembers the rate agreed with a family (owner decision 2027-01-01). Staff only, never on the quotation PDF.
-- offer_duration: EVERY_MONTH or ONCE. Empty on quotations made before this rule and on subjects without an offer.
ALTER TABLE "quotation_line_items" ADD COLUMN "offer_duration" VARCHAR(20);

-- Why the offer was given, for Finance, the Sales Head and the Mentor.
-- rate_changed: the quotation moves away from the agreed rate, so the Sales Head checks it even after enrolment.
ALTER TABLE "quotations"
  ADD COLUMN "offer_reason" TEXT,
  ADD COLUMN "rate_changed" BOOLEAN NOT NULL DEFAULT false;
