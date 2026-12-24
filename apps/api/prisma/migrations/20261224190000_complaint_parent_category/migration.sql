-- The form offers the category "Parent" for a complaint about a parent, but the first version of this check did not know it.
ALTER TABLE "mentoring_complaints" DROP CONSTRAINT "mentoring_complaints_category_check";
ALTER TABLE "mentoring_complaints" ADD CONSTRAINT "mentoring_complaints_category_check" CHECK ("category" IN ('TUTOR', 'TIMETABLE', 'PAYMENT', 'ACADEMIC_PROGRESS', 'PARENT', 'OTHER'));
