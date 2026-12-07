/** Lead statuses that end the sales process, so no further follow-up is needed. */
const CLOSED_LEAD_STATUSES = ['LOST', 'NOT_INTERESTED', 'PAID', 'ENROLLED', 'JUNK'];

/**
 * A completed follow-up must be followed by a next one unless the outcome is
 * Junk or the lead is already Lost, Not Interested, Enrolled/Paid or Junk.
 */
export function isNextFollowUpRequired(classification: string | undefined, leadStatus: string | undefined): boolean {
  if (classification === 'JUNK') return false;
  if (leadStatus && CLOSED_LEAD_STATUSES.includes(leadStatus)) return false;
  return true;
}
