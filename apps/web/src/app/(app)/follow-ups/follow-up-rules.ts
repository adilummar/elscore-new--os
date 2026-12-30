/**
 * Sales keeps contacting a lead until it enrols or says it is not interested (owner decision 2026-12-30), so a next
 * follow-up is optional only in these statuses. No Response stays in the loop. Enrolled is out of it: Sales may still
 * follow up there when a payment is pending.
 */
const NEXT_FOLLOW_UP_OPTIONAL_STATUSES = ['ENROLLED', 'PAID', 'NOT_INTERESTED', 'LOST', 'JUNK'];

/** A completed follow-up must be followed by a next one, unless the outcome is Junk or the lead is in a status above. */
export function isNextFollowUpRequired(classification: string | undefined, leadStatus: string | undefined): boolean {
  if (classification === 'JUNK') return false;
  if (leadStatus && NEXT_FOLLOW_UP_OPTIONAL_STATUSES.includes(leadStatus)) return false;
  return true;
}

type FollowUpLead = { status?: string; paymentPending?: boolean } | null | undefined;

/** The line under "Schedule Next Follow-up" that says whether it is needed. */
export function nextFollowUpHint(classification: string | undefined, lead: FollowUpLead): string {
  if (isNextFollowUpRequired(classification, lead?.status)) return 'Required until the lead enrols or is not interested.';
  if (classification === 'JUNK') return 'Optional: the outcome is Junk.';
  if (lead?.status === 'ENROLLED') {
    return lead.paymentPending ? 'Optional: a payment is still pending.' : 'Not needed: enrolled, with no payment pending.';
  }
  return 'Optional: this lead is closed.';
}

/** What the lead page says when no follow-up is scheduled. */
export function noFollowUpNote(lead: FollowUpLead): { text: string; urgent: boolean } {
  if (isNextFollowUpRequired(undefined, lead?.status)) return { text: 'Schedule the next follow-up for this lead.', urgent: true };
  if (lead?.status === 'ENROLLED') {
    return lead.paymentPending
      ? { text: 'A payment is still pending. Follow up if needed.', urgent: false }
      : { text: 'Enrolled, with no payment pending. No follow-up needed.', urgent: false };
  }
  return { text: 'This lead is closed. No follow-up needed.', urgent: false };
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
