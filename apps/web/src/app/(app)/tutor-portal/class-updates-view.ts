import type { ClassItem } from '../mentoring/class-view';
import { tutorConsumed } from '../mentoring/consumption-view';
import type { PayState } from './earnings-view';

/** Where a class stands for the tutor. UPCOMING has not been held yet; CLOSED was cancelled, not held or not counted. */
export type ClassGroup = PayState | 'UPCOMING' | 'CLOSED';
export type ClassFilter = PayState | 'ALL';

export function classGroup(c: ClassItem): ClassGroup {
  if (tutorConsumed(c)) return 'CONSUMED';
  if (c.state === 'RETURNED_FOR_CORRECTION' || c.state === 'AWAITING_TUTOR_UPDATE' || (c.blockers ?? []).length > 0) return 'YOURS';
  if (c.state === 'AWAITING_MENTOR_VERIFICATION') return 'MENTOR';
  if (c.state === 'VERIFIED' || c.state === 'NOT_CONDUCTED' || c.state === 'CANCELLED') return 'CLOSED';
  return 'UPCOMING';
}

/** The part of the class window that starts open: the reminder until the class is held, the tutor's steps from then on. */
export const workspaceTab = (c: ClassItem) => (classGroup(c) === 'UPCOMING' ? 'before' : 'after');

/** After the Mentor verifies, the tutor can still send their first update, so their pay can be recorded. */
export const canUpdate = (c: ClassItem) =>
  ['SCHEDULED', 'RESCHEDULED', 'RETURNED_FOR_CORRECTION', 'AWAITING_MENTOR_VERIFICATION'].includes(c.status) || (c.status === 'VERIFIED' && c.tutorPay === 'WAITING_FOR_TUTOR' && !c.update);

const SHORT: Array<[RegExp, (n: string) => string]> = [
  [/^The tutor class update has not been submitted/, () => 'Send class update'],
  [/^Sharing the voice recording in the group/, () => 'Tick voice recording shared'],
  [/^At least (\d+) post-class activities are needed\. (\d+) created/, (n) => `Add activities (${n})`],
  [/^Sharing at least (\d+) activities in the group has not been confirmed\. (\d+) confirmed/, (n) => `Confirm activities shared (${n})`],
];

/** A step the server says is missing, in a few words. A step this page does not know keeps the server's own words. */
export function shortStep(step: string): string {
  for (const [pattern, words] of SHORT) {
    const m = step.match(pattern);
    if (m) return words(m[2] !== undefined ? `${m[2]} of ${m[1]}` : '');
  }
  return step;
}

/** The steps left on a class, in a few words. The server lists none until the class is reported, so the update itself is named here. */
export function stepsLeft(c: ClassItem): string[] {
  const steps = (c.blockers ?? []).map(shortStep);
  return steps.length === 0 && c.state === 'AWAITING_TUTOR_UPDATE' ? ['Send class update'] : steps;
}

/** What the page shows first: the classes with work for the tutor, or all of them when there is none. */
export const openingFilter = (classes: readonly ClassItem[]): ClassFilter => (classes.some((c) => classGroup(c) === 'YOURS') ? 'YOURS' : 'ALL');
