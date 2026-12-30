import { hoursText } from './hours-text';

/** Enrolling a child before any payment (owner decision 2026-12-30). The API enforces the same rules. */
export interface UnpaidStart {
  usedMinutes: number;
  limitMinutes: number;
  /** Since when classes are paused, or null while they may run. */
  stoppedSince?: string | null;
}

type Child = {
  enrollmentState?: string | null;
  enrollmentHandover?: unknown;
  demoSkippedAt?: string | null;
  demos?: Array<{ status?: string | null }> | null;
  requirements?: Array<{ removedAt?: string | null }> | null;
};

/** A child with a subject and a completed (or skipped) demo, on a lead that is not closed or archived. */
export function canEnrolBeforePayment(lead: { status?: string | null; isArchived?: boolean | null } | null | undefined, child: Child): boolean {
  if (!lead || lead.isArchived || ['NOT_INTERESTED', 'LOST', 'JUNK'].includes(lead.status ?? '')) return false;
  if (child.enrollmentHandover || child.enrollmentState === 'ENROLLED') return false;
  const demoDone = Boolean(child.demoSkippedAt) || (child.demos ?? []).some((d) => d.status === 'COMPLETED');
  return demoDone && (child.requirements ?? []).some((r) => !r.removedAt);
}

/** What Sales and the Mentor read: how much of the time is used, or why classes are paused. */
export function unpaidStartText(u: UnpaidStart): { title: string; detail: string; paused: boolean } {
  const paused = Boolean(u.stoppedSince) || u.usedMinutes >= u.limitMinutes;
  const limit = hoursText(u.limitMinutes);
  return paused
    ? { paused, title: 'Classes paused: payment pending', detail: `The ${limit} of classes before payment are used. Classes start again within a few minutes of Finance verifying a payment.` }
    : { paused, title: 'Payment pending', detail: `Enrolled before payment. ${u.usedMinutes > 0 ? hoursText(u.usedMinutes) : '0 h'} of ${limit} used, then classes pause.` };
}
