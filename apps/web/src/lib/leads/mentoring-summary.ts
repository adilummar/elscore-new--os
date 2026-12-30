import type { UnpaidStart } from './unpaid-start';

/** What Sales sees about an enrolled child on the lead page: the Mentor, where the classes stand, and how many are done. */
export interface MentoringSummaryInput {
  status: string;
  mentorName?: string | null;
  classesDone?: number | null;
  unpaidStart?: UnpaidStart | null;
}

const CLASS_STATUS: Record<string, string> = {
  ACTIVATED: 'Classes running',
  STUDENT_PAUSED: 'Classes paused',
  STUDENT_STOPPED: 'Classes stopped',
  CANCELLED: 'Cancelled',
};

export function mentoringSummary(activation: MentoringSummaryInput | null | undefined): string {
  if (!activation) return 'Handover not finished';
  const done = activation.classesDone ?? 0;
  return [
    activation.mentorName ? `Mentor: ${activation.mentorName}` : 'No Mentor yet',
    // Every earlier status is part of the setup before the first class.
    activation.status === 'ACTIVATED' && activation.unpaidStart?.stoppedSince ? 'Classes paused: payment pending' : CLASS_STATUS[activation.status] ?? 'Classes not started',
    `${done} ${done === 1 ? 'class' : 'classes'} done`,
  ].join(' · ');
}
