import { hasDemoStarted } from './demo-access';

/** The button that opens the choices, the same words everywhere. */
export const PARENT_STATUS_BUTTON = 'Parent status / No-show';

export type ParentStatus = 'CONFIRMED' | 'NO_ANSWER' | 'NEW_TIME' | 'NOT_COMING' | 'NO_SHOW';

const LABEL: Record<ParentStatus, string> = {
  CONFIRMED: 'Will join',
  NO_ANSWER: 'No answer',
  NEW_TIME: 'Wants another time',
  NOT_COMING: 'Not coming',
  NO_SHOW: 'Did not join (no-show)',
};

/** What the parent last said, for the lists and the demo page. Null when nothing was saved or they have confirmed. */
export function parentReplyText(demo: { parentReply?: string | null; parentConfirmedAt?: string | null } | null | undefined): string | null {
  if (!demo?.parentReply || demo.parentConfirmedAt) return null;
  return LABEL[demo.parentReply as ParentStatus] ?? null;
}

/** Why this answer cannot be saved on a demo now, or undefined when it can. */
export function whyNotFor(status: ParentStatus, demo: Parameters<typeof parentChoices>[0], now: Date = new Date()): string | undefined {
  const choice = parentChoices(demo, now).find((c) => c.value === status);
  return choice ? choice.blocked : 'already confirmed';
}

/** One open demo of a family, as the API lists it. */
export interface FamilyDemo {
  id: string;
  legacyDemoId?: string | null;
  studentName: string;
  subject: string;
  scheduledAt: string;
  operationalStage?: string | null;
  parentConfirmedAt?: string | null;
  whatsappOpenedAt?: string | null;
}

export const isSameDemo = (demo: FamilyDemo, ids: Array<string | null | undefined>) =>
  ids.includes(demo.id) || Boolean(demo.legacyDemoId && ids.includes(demo.legacyDemoId));

/** The other demos that can go in the same WhatsApp message: the link is there and the class has not started. */
export function shareableWith(family: FamilyDemo[], now: Date = new Date()): FamilyDemo[] {
  return family.filter((d) => (d.operationalStage === 'LINK_SHARED' || d.operationalStage === 'PARENT_CONFIRMATION') && !hasDemoStarted(d.scheduledAt, now));
}

export interface ParentChoice {
  value: ParentStatus;
  label: string;
  /** Why it cannot be chosen yet. */
  blocked?: string;
}

/** The choices for a demo now. The API checks the same rules again. */
export function parentChoices(
  demo: { scheduledAt?: string | null; operationalStage?: string | null; parentConfirmedAt?: string | null },
  now: Date = new Date(),
): ParentChoice[] {
  const linkReady = demo.operationalStage === 'LINK_SHARED' || demo.operationalStage === 'PARENT_CONFIRMATION';
  const choice = (value: ParentStatus, blocked?: string): ParentChoice => ({ value, label: LABEL[value], ...(blocked ? { blocked } : {}) });
  return [
    choice('CONFIRMED', linkReady ? undefined : 'after the meeting link is added'),
    ...(demo.parentConfirmedAt ? [] : [choice('NO_ANSWER')]),
    choice('NEW_TIME'),
    choice('NOT_COMING'),
    choice('NO_SHOW', hasDemoStarted(demo.scheduledAt, now) ? undefined : 'after the demo starts'),
  ];
}
