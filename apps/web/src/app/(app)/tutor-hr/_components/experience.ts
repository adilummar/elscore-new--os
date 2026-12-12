/** Tutor HR stores a candidate's teaching experience in months. */
export const MAX_EXPERIENCE_MONTHS = 960; // 80 years

/** "0 months", "1 month", "8 months", "18 months (1 yr 6 mo)", "24 months (2 yrs)". Empty for unknown. */
export function formatExperienceMonths(months: number | null | undefined): string {
  if (months == null) return '';
  const base = `${months} ${months === 1 ? 'month' : 'months'}`;
  if (months < 12) return base;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `${base} (${y} ${y === 1 ? 'yr' : 'yrs'}${m ? ` ${m} mo` : ''})`;
}
