-- Student prices can be set in AED or INR. Every existing price stays in AED.
ALTER TABLE "pricing_slabs" ADD COLUMN "currency" "Currency" NOT NULL DEFAULT 'AED';
ALTER TABLE "exceptional_subject_rates" ADD COLUMN "currency" "Currency" NOT NULL DEFAULT 'AED';

-- One active rate per subject (and grade) in each currency.
DROP INDEX "exceptional_subject_rates_active_subject_all_grades_key";
DROP INDEX "exceptional_subject_rates_active_subject_grade_key";
CREATE UNIQUE INDEX "exceptional_subject_rates_active_subject_all_grades_key"
  ON "exceptional_subject_rates"("subject_id", "currency") WHERE "grade_id" IS NULL AND "is_active";
CREATE UNIQUE INDEX "exceptional_subject_rates_active_subject_grade_key"
  ON "exceptional_subject_rates"("subject_id", "grade_id", "currency") WHERE "grade_id" IS NOT NULL AND "is_active";
