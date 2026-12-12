-- Grades per subject for tutor candidates: Hiring now picks grades for each subject (e.g. Mathematics KG to Grade 8,
-- English Grade 1 to Grade 5). tutor_lead_subjects and tutor_lead_grades stay, kept by the API as the union, so tutor
-- transfer, matching and every other reader work as before.
CREATE TABLE "tutor_lead_subject_grades" (
    "tutor_lead_id" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "grade_id" TEXT NOT NULL,

    CONSTRAINT "tutor_lead_subject_grades_pkey" PRIMARY KEY ("tutor_lead_id","subject_id","grade_id")
);

CREATE INDEX "tutor_lead_subject_grades_subject_id_grade_id_idx" ON "tutor_lead_subject_grades"("subject_id", "grade_id");

ALTER TABLE "tutor_lead_subject_grades" ADD CONSTRAINT "tutor_lead_subject_grades_tutor_lead_id_fkey" FOREIGN KEY ("tutor_lead_id") REFERENCES "tutor_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tutor_lead_subject_grades" ADD CONSTRAINT "tutor_lead_subject_grades_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tutor_lead_subject_grades" ADD CONSTRAINT "tutor_lead_subject_grades_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Existing candidates: until now every grade applied to every subject, so each subject gets all of the candidate's grades.
INSERT INTO "tutor_lead_subject_grades" ("tutor_lead_id", "subject_id", "grade_id")
SELECT s."tutor_lead_id", s."subject_id", g."grade_id"
FROM "tutor_lead_subjects" s
JOIN "tutor_lead_grades" g ON g."tutor_lead_id" = s."tutor_lead_id"
ON CONFLICT DO NOTHING;
