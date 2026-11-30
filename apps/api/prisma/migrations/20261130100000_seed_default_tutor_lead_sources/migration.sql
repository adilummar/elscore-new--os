-- Seed default tutor lead sources.
-- "Lead source" is required to register a tutor lead; with an empty table the dropdown has
-- no options, Register lead stays disabled and no hiring journey can start.
-- Insert-only and idempotent: existing sources (any casing) are never changed or duplicated.
INSERT INTO "tutor_lead_sources" ("id", "name", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid()::text, d.name, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('Instagram'),
  ('Facebook'),
  ('WhatsApp'),
  ('Job portal'),
  ('Referral'),
  ('Walk-in'),
  ('Other')
) AS d(name)
WHERE NOT EXISTS (
  SELECT 1 FROM "tutor_lead_sources" s WHERE lower(s."name") = lower(d.name)
);
