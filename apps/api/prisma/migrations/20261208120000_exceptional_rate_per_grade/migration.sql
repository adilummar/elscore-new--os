-- Exceptional subject rates can now be set per grade.
-- grade_id NULL keeps the existing meaning: the rate applies to every grade of the subject.
-- A rate for an exact grade overrides the all-grades rate for that grade.

-- DropIndex (one rate per subject, ever)
DROP INDEX "exceptional_subject_rates_subject_id_key";

-- AlterTable
ALTER TABLE "exceptional_subject_rates" ADD COLUMN "grade_id" TEXT;

-- AddForeignKey
ALTER TABLE "exceptional_subject_rates"
  ADD CONSTRAINT "exceptional_subject_rates_grade_id_fkey"
  FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "exceptional_subject_rates_subject_id_grade_id_is_active_idx"
  ON "exceptional_subject_rates"("subject_id", "grade_id", "is_active");

-- At most one active all-grades rate per subject, and one active rate per subject and grade.
CREATE UNIQUE INDEX "exceptional_subject_rates_active_subject_all_grades_key"
  ON "exceptional_subject_rates"("subject_id") WHERE "grade_id" IS NULL AND "is_active";
CREATE UNIQUE INDEX "exceptional_subject_rates_active_subject_grade_key"
  ON "exceptional_subject_rates"("subject_id", "grade_id") WHERE "grade_id" IS NOT NULL AND "is_active";
