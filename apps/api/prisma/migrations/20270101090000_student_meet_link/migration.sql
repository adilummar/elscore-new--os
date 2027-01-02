-- One Google Meet link per student, used for every subject (owner decision 2027-01-01). It was kept per subject before.
ALTER TABLE "mentoring_activations" ADD COLUMN "meet_link" TEXT;

-- Keep the links already saved: the current assignment's link first, then the newest.
UPDATE "mentoring_activations" a
SET "meet_link" = l."meet_link"
FROM (
  SELECT DISTINCT ON ("activation_id") "activation_id", "meet_link"
  FROM "mentoring_tutor_assignments"
  WHERE "meet_link" IS NOT NULL
  ORDER BY "activation_id", ("status" IN ('ACTIVE', 'NEEDS_REVIEW')) DESC, "assigned_at" DESC
) l
WHERE l."activation_id" = a."id";
