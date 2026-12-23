-- Tutor pay from pay slabs, and a Tutor ID for every tutor.
-- Additive: one nullable column, and Tutor IDs filled in where they are missing. No amount or rate is changed.

-- 1. Which slab a class was priced from. NULL means the class has no rate yet, or was priced from the older tutor rate.
ALTER TABLE "tutor_class_records" ADD COLUMN "rate_slab_id" TEXT;

CREATE INDEX "tutor_class_records_rate_slab_id_idx" ON "tutor_class_records"("rate_slab_id");

ALTER TABLE "tutor_class_records" ADD CONSTRAINT "tutor_class_records_rate_slab_id_fkey"
  FOREIGN KEY ("rate_slab_id") REFERENCES "tutor_salary_slabs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Give a Tutor ID to every tutor profile without one, oldest first, continuing the existing TUT sequence.
--    "verified_at" stays empty: these tutors did not go through the Ready for Assignment step.
INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES ('TUT', 1, 'TUT', 4)
ON CONFLICT ("entity_type") DO NOTHING;

DO $$
DECLARE
  seq   record;
  tutor record;
  n     integer;
BEGIN
  -- The same row lock the API takes when it issues an ID, so the two can never issue the same number.
  SELECT "next_number", "prefix", "padding" INTO seq FROM "sequences" WHERE "entity_type" = 'TUT' FOR UPDATE;
  n := seq."next_number";

  FOR tutor IN
    SELECT "id" FROM "tutor_profiles" WHERE "tutor_code" IS NULL ORDER BY "created_at", "id"
  LOOP
    UPDATE "tutor_profiles"
       SET "tutor_code" = seq."prefix" || '-' || lpad(n::text, greatest(seq."padding", length(n::text)), '0')
     WHERE "id" = tutor."id";
    n := n + 1;
  END LOOP;

  UPDATE "sequences" SET "next_number" = n WHERE "entity_type" = 'TUT';
END
$$;
