-- A complaint can now be raised by a parent (about a tutor or anything else) or by a tutor (about a parent). Existing rows are parent complaints.
ALTER TABLE "mentoring_complaints" ADD COLUMN "raised_by" TEXT NOT NULL DEFAULT 'PARENT';
