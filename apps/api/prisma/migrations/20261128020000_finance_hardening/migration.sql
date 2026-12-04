-- Finance hardening: close gaps found in review of the foundation migration.
-- The earlier ledger trigger only checked nine columns, so description, evidence,
-- bank reference, category, creator etc. could still be rewritten, and collections /
-- payment submissions had no update protection at all.

-- Ledger entries: only `reconciliation` may change freely; `status` may only go POSTED -> REVERSED.
CREATE OR REPLACE FUNCTION ledger_entries_guard_update() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'reconciliation' - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'reconciliation' - 'status') THEN
    RAISE EXCEPTION 'ledger_entries are immutable; post a reversal instead';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (OLD."status" = 'POSTED' AND NEW."status" = 'REVERSED') THEN
    RAISE EXCEPTION 'ledger entry status can only change from POSTED to REVERSED';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Verified collections: only `status` may change, and only POSTED -> REVERSED.
CREATE OR REPLACE FUNCTION collections_guard_update() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
    RAISE EXCEPTION 'collections are immutable; record a reversal instead';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (OLD."status" = 'POSTED' AND NEW."status" = 'REVERSED') THEN
    RAISE EXCEPTION 'collection status can only change from POSTED to REVERSED';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER collections_no_edit BEFORE UPDATE ON "collections"
  FOR EACH ROW EXECUTE FUNCTION collections_guard_update();

-- Payment submissions: a verified submission is frozen; no submission is ever deleted.
CREATE OR REPLACE FUNCTION payment_submissions_guard_update() RETURNS trigger AS $$
BEGIN
  IF OLD."verification" = 'VERIFIED' THEN
    RAISE EXCEPTION 'a verified payment submission cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payment_submissions_no_edit_when_verified BEFORE UPDATE ON "payment_submissions"
  FOR EACH ROW EXECUTE FUNCTION payment_submissions_guard_update();
CREATE TRIGGER payment_submissions_no_delete BEFORE DELETE ON "payment_submissions"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();
