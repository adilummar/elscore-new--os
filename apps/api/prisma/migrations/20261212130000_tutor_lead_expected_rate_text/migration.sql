-- The tutor candidate's expected hourly rate becomes free text, so staff can write it as the candidate said it
-- (amount, currency and terms, e.g. "40 AED per hour, negotiable"). Nothing calculates from this column.
-- Existing amounts are kept as text without trailing zeros: 35.00 -> "35", 40.50 -> "40.5".
ALTER TABLE "tutor_leads"
  ALTER COLUMN "expected_hourly_rate" TYPE TEXT
  USING CASE
    WHEN "expected_hourly_rate" IS NULL THEN NULL
    ELSE regexp_replace(regexp_replace("expected_hourly_rate"::text, '(\.\d*?)0+$', '\1'), '\.$', '')
  END;
