-- Tutor HR now enters a candidate's teaching experience in months instead of years.
-- Every form that saved these columns asked for years, so existing values are years: convert them to months.
-- Tutor profiles (tutor_profiles.teaching_experience_years) stay in whole years and are not touched.
UPDATE "tutor_leads"
SET "total_teaching_experience"   = "total_teaching_experience" * 12,
    "offline_teaching_experience" = "offline_teaching_experience" * 12,
    "online_teaching_experience"  = "online_teaching_experience" * 12
WHERE "total_teaching_experience" IS NOT NULL
   OR "offline_teaching_experience" IS NOT NULL
   OR "online_teaching_experience" IS NOT NULL;
