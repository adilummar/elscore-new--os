-- Regular class schedule and teaching language, captured when a demo is booked.
ALTER TABLE "students"
  ADD COLUMN "class_start_time" TEXT,
  ADD COLUMN "class_end_time" TEXT,
  ADD COLUMN "class_days" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "teaching_language" TEXT;
