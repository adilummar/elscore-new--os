-- A Mentor can conduct an exam too (owner decision 2026-12-17). Widens the allowed values only; no row changes.
ALTER TABLE "mentoring_exams" DROP CONSTRAINT "mentoring_exams_responsible_check";
ALTER TABLE "mentoring_exams" ADD CONSTRAINT "mentoring_exams_responsible_check" CHECK ("responsible_type" IN ('TUTOR', 'MENTOR', 'PARENT', 'OTHER'));
