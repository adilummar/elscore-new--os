import { dateText } from './student-hub-view';

/** Whether a student is taking classes, and why not. The API checks every rule again and decides who may change it. */
export type StatusAction = 'PAUSE' | 'STOP' | 'RESTART';
export interface StatusPeriod {
  id: string; kind: 'PAUSE' | 'STOP'; reason: string; details: string | null; from: string; to: string | null; byName: string | null; endedByName: string | null; endNote: string | null; expectedReturnOn: string | null;
}
export interface StudentStatus { status: string; current: StatusPeriod | null; actions: StatusAction[]; periods: StatusPeriod[]; today: string }

export const REASONS: Record<'PAUSE' | 'STOP', Array<[string, string]>> = {
  PAUSE: [['TRAVEL', 'Travel or vacation'], ['ILLNESS', 'Illness'], ['SCHOOL_EXAMS', 'School exams'], ['PAYMENT', 'Payment pending'], ['NO_TUTOR', 'Waiting for a tutor'], ['PARENT_REQUEST', 'Parent asked for a break'], ['OTHER', 'Another reason']],
  STOP: [['COMPLETED', 'Course completed'], ['PAYMENT', 'Cannot continue paying'], ['NOT_SATISFIED', 'Not satisfied with the classes'], ['OTHER_CENTRE', 'Joined another centre'], ['RELOCATED', 'Moved away'], ['NO_RESPONSE', 'Parent stopped responding'], ['PARENT_REQUEST', 'Parent asked to stop'], ['OTHER', 'Another reason']],
};
export const ACTION_LABELS: Record<StatusAction, string> = { PAUSE: 'Pause student', STOP: 'Stop student', RESTART: 'Restart student' };

/** What happens, said before the person confirms. */
export function actionEffect(action: StatusAction, status: string): string {
  if (action === 'PAUSE') return 'Classes stop from now until you restart the student. Tutors keep their times, and classes already taught can still be verified.';
  if (action === 'STOP') return 'Classes end from now. The tutors\' times and the Mentor\'s hours become free. All records are kept, and you can restart the student later.';
  return status === 'STUDENT_STOPPED'
    ? 'Classes start again from now. Each tutor is checked again, because they may have taken other classes since.'
    : 'Classes start again from now, with the same timetable and tutors.';
}

export interface StatusDraft { reasonCode: string; details: string; expectedReturnOn: string }
export const emptyStatusDraft = (): StatusDraft => ({ reasonCode: '', details: '', expectedReturnOn: '' });

export function statusDraftProblem(action: StatusAction, d: StatusDraft, today: string): string | null {
  if (action === 'RESTART') return null;
  if (!d.reasonCode) return 'Choose a reason.';
  if (d.reasonCode === 'OTHER' && !d.details.trim()) return 'Say what the reason is.';
  if (action === 'PAUSE' && d.expectedReturnOn && d.expectedReturnOn <= today) return 'The return date must be after today.';
  return null;
}

export const statusBody = (action: StatusAction, d: StatusDraft) => ({
  action,
  ...(action !== 'RESTART' ? { reasonCode: d.reasonCode } : {}),
  ...(d.details.trim() ? { details: d.details.trim() } : {}),
  ...(action === 'PAUSE' && d.expectedReturnOn ? { expectedReturnOn: d.expectedReturnOn } : {}),
});

/** One earlier pause or stop as a sentence. */
export const periodLine = (p: StatusPeriod): string =>
  `${p.kind === 'PAUSE' ? 'Paused' : 'Stopped'} ${dateText(p.from)}${p.to ? ` to ${dateText(p.to)}` : ', still open'}. ${p.reason}${p.details ? `: ${p.details}` : ''}`;
