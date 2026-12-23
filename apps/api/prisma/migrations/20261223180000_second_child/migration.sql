-- A second child of an enrolled family (owner decision 2026-12-23): the Sales Head may skip the demo or remove the
-- registration fee, always with a reason. Both columns are empty for everyone else.
ALTER TABLE "students"
  ADD COLUMN "demo_skipped_at" TIMESTAMP(3),
  ADD COLUMN "demo_skipped_by" TEXT,
  ADD COLUMN "demo_skipped_reason" TEXT,
  ADD CONSTRAINT "students_demo_skipped_complete"
    CHECK (("demo_skipped_at" IS NULL) = ("demo_skipped_by" IS NULL) AND ("demo_skipped_at" IS NULL) = ("demo_skipped_reason" IS NULL)),
  ADD CONSTRAINT "students_demo_skipped_by_fkey"
    FOREIGN KEY ("demo_skipped_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "quotations"
  ADD COLUMN "fee_removed_reason" TEXT,
  ADD CONSTRAINT "quotations_fee_removed_means_no_fee" CHECK ("fee_removed_reason" IS NULL OR "registration_fee" = 0);
