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
