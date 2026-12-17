import { isDateString } from '../tutor/tutor-calendar';

/**
 * Whether a student is taking classes: Active, Paused or Stopped, with the reason (owner decision 2026-12-17). Pure rules, no database.
 * Paused: classes wait, the tutors keep the times. Stopped: the student has left, so the tutors' times and the Mentor's hours are free
 * again. Both can be restarted, and everything recorded before stays.
 */
export const STATUS_ACTIONS = ['PAUSE', 'STOP', 'RESTART'] as const;
export type StatusAction = (typeof STATUS_ACTIONS)[number];
export type HoldAction = Exclude<StatusAction, 'RESTART'>;

export const PAUSE_REASONS: Record<string, string> = {
  TRAVEL: 'Travel or vacation',
  ILLNESS: 'Illness',
  SCHOOL_EXAMS: 'School exams',
  PAYMENT: 'Payment pending',
  NO_TUTOR: 'Waiting for a tutor',
  PARENT_REQUEST: 'Parent asked for a break',
  OTHER: 'Another reason',
};
export const STOP_REASONS: Record<string, string> = {
  COMPLETED: 'Course completed',
  PAYMENT: 'Cannot continue paying',
  NOT_SATISFIED: 'Not satisfied with the classes',
  OTHER_CENTRE: 'Joined another centre',
  RELOCATED: 'Moved away',
  NO_RESPONSE: 'Parent stopped responding',
  PARENT_REQUEST: 'Parent asked to stop',
  OTHER: 'Another reason',
};
export const reasonsFor = (kind: HoldAction) => (kind === 'PAUSE' ? PAUSE_REASONS : STOP_REASONS);
export const reasonLabel = (kind: string, code: string | null) => (code && (kind === 'STOP' ? STOP_REASONS : PAUSE_REASONS)[code]) || 'No reason recorded';

export const isHeld = (status: string) => status === 'STUDENT_PAUSED' || status === 'STUDENT_STOPPED';

/** What can be done from a status. A student nobody has taken yet is still with allocation, and a cancelled one is closed. */
export function actionsFrom(status: string): StatusAction[] {
  if (status === 'STUDENT_PAUSED') return ['RESTART', 'STOP'];
  if (status === 'STUDENT_STOPPED') return ['RESTART'];
  if (status === 'CANCELLED' || status === 'AWAITING_ALLOCATION') return [];
  return ['PAUSE', 'STOP'];
}

export interface StatusChange {
  action: StatusAction;
  reasonCode: string | null;
  details: string | null;
  expectedReturnOn: string | null;
}

export function checkStatusChange(body: unknown, today: string): { ok: true; value: StatusChange } | { ok: false; message: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const no = (message: string) => ({ ok: false as const, message });
  const action = STATUS_ACTIONS.find((a) => a === b.action);
  if (!action) return no('Choose whether to pause, stop or restart the student.');
  if (b.details !== undefined && b.details !== null && typeof b.details !== 'string') return no('The details must be text.');
  const details = typeof b.details === 'string' && b.details.trim() ? b.details.trim() : null;
  if (details && details.length > 500) return no('Keep the details under 500 characters.');
  if (action === 'RESTART') return { ok: true, value: { action, reasonCode: null, details, expectedReturnOn: null } };
  const reasonCode = typeof b.reasonCode === 'string' && Object.prototype.hasOwnProperty.call(reasonsFor(action), b.reasonCode) ? b.reasonCode : null;
  if (!reasonCode) return no(`Choose why the student is being ${action === 'PAUSE' ? 'paused' : 'stopped'}.`);
  if (reasonCode === 'OTHER' && !details) return no('Say what the reason is.');
  const back = action === 'PAUSE' && b.expectedReturnOn ? b.expectedReturnOn : null;
  if (back !== null && !isDateString(back)) return no('Choose a real date for the return.');
  if (back !== null && (back) <= today) return no('The return date must be after today.');
  return { ok: true, value: { action, reasonCode, details, expectedReturnOn: back } };
}
