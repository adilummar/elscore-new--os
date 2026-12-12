/**
 * Teaching experience: Tutor HR enters and stores a candidate's experience in months (tutor_leads.*_teaching_experience).
 * The tutor profile keeps whole years (tutor_profiles.teaching_experience_years), which Mentoring shows and ranks by.
 */
export const MAX_EXPERIENCE_MONTHS = 960; // 80 years

/** The expected hourly rate is free text (amount, currency, terms). */
export const EXPECTED_RATE_MAX = 200;

/** Completed years in a number of months: 18 months is 1 year. Null stays null. */
export function experienceMonthsToYears(months: number | null | undefined): number | null {
  return months == null ? null : Math.floor(months / 12);
}
