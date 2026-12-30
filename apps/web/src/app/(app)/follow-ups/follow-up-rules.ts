/**
 * Lead statuses where a next follow-up is optional (owner decision 2026-12-14):
 * Not Interested and everything after it in the status list, plus Paid.
 * New through Enrolled (Demo Booked, Demo Completed, Negotiation, Nurture
 * included) always need a next follow-up.
 */
const NEXT_FOLLOW_UP_OPTIONAL_STATUSES = ['NOT_INTERESTED', 'NO_RESPONSE', 'LOST', 'JUNK', 'PAID'];

/**
 * A completed follow-up must be followed by a next one unless the outcome is
 * Junk or the lead is Not Interested, No Response, Lost, Junk or Paid.
 */
export function isNextFollowUpRequired(classification: string | undefined, leadStatus: string | undefined): boolean {
  if (classification === 'JUNK') return false;
  if (leadStatus && NEXT_FOLLOW_UP_OPTIONAL_STATUSES.includes(leadStatus)) return false;
  return true;
}

/** Roles that keep follow-up delete even when they also hold Sales Counsellor. */
const FOLLOW_UP_DELETE_ROLES = ['CEO', 'SALES_HEAD'];

/**
 * Delete a follow-up (owner decision 2026-12-14): never for a Sales Counsellor.
 * Sales Head and the CEO keep it; anyone else needs followup.delete.
 */
export function canDeleteFollowUp(
  hasPermission: (code: string) => boolean,
  roles: readonly string[] | null | undefined,
): boolean {
  const list = roles ?? [];
  if (list.some((r) => FOLLOW_UP_DELETE_ROLES.includes(r))) return hasPermission('followup.delete');
  if (list.includes('SALES_COUNSELLOR')) return false;
  return hasPermission('followup.delete');
}

/** A follow-up is always for now or later (owner decision 2026-12-29). The API refuses a past time too. */
export const PAST_FOLLOW_UP_MESSAGE = 'This date or time has already passed. Choose a later one.';

export function isPastFollowUp(at: Date | string, now: Date = new Date()): boolean {
  return new Date(at).getTime() < now.getTime();
}
