-- A quotation made by Sales needs the Sales Head before it can go to Finance (owner decision 2026-12-29).
-- PENDING, APPROVED or REJECTED. Empty means no check is needed: quotations made before this rule, and Mentoring's.
ALTER TABLE "quotations"
  ADD COLUMN "head_check" VARCHAR(20),
  ADD COLUMN "head_check_reason" TEXT,
  ADD COLUMN "head_check_at" TIMESTAMP(3),
  ADD COLUMN "head_check_by" TEXT,
  ADD CONSTRAINT "quotations_head_check_by_fkey"
    FOREIGN KEY ("head_check_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "quotations_head_check_idx" ON "quotations"("head_check");
