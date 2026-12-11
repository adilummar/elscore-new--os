-- The coordinator's optional review of the tutor in a demo (owner decision 2026-12-11).
-- Additive only: two nullable columns, no existing data changes.
ALTER TABLE "demo_feedback_records" ADD COLUMN "tutor_went_well" TEXT;
ALTER TABLE "demo_feedback_records" ADD COLUMN "tutor_needs_improvement" TEXT;
