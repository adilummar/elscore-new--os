/**
 * What the daily class screens show and how a tutor's update is turned into a request. The API decides every state, date,
 * minute and rule; this file only arranges what it sent and checks the obvious before asking. Dates stay plain text.
 */
import { formatRange, minutesToClock } from './tutor-availability';

export type ClassState =
  | 'SCHEDULED' | 'REMINDER_PENDING' | 'REMINDER_SENT' | 'AWAITING_TUTOR_UPDATE' | 'AWAITING_MENTOR_VERIFICATION' | 'RETURNED_FOR_CORRECTION' | 'VERIFIED' | 'NOT_CONDUCTED' | 'RESCHEDULED' | 'CANCELLED';

export interface ChecklistRow { key: string; label: string; done: boolean; detail: string }

export interface ClassUpdate {
  conducted: boolean | null;
  actualStartMinute: number | null;
  actualEndMinute: number | null;
  actualMinutes: number | null;
  subjectCovered: string | null;
  topicsCovered: string | null;
  attendance: string | null;
  participation: string | null;
  classNotes: string | null;
  notConductedReason: string | null;
  activities: string[];
  otherActivity: string | null;
  evaluationRemarks: string | null;
  coveredRemarks: string | null;
  voice: { sentAt: string | null; receivedAt: string | null; remarks: string | null };
  submittedAt: string | null;
  homework?: string | null;
  portionsCompleted?: string | null;
  chapters?: string[];
  /** How many times the update was submitted. */
  version?: number;
}

export interface ClassItem {
  key: string;
  sessionId: string | null;
  activationId: string;
  studentName: string;
  subjectId: string;
  subjectName: string;
  tutorProfileId: string;
  tutorName: string;
  date: string;
  startMinute: number;
  endMinute: number;
  scheduledMinutes: number;
  moved: boolean;
  status: string;
  state: ClassState;
  stateLabel: string;
  reminder: { status: string | null; sentAt: string | null; acknowledgedAt: string | null } | null;
  tutorConfirmation: 'ACKNOWLEDGED' | 'SENT' | 'NOT_SENT';
  mentorVerification: 'VERIFIED' | 'NOT_CONDUCTED' | 'PENDING';
  update: ClassUpdate | null;
  checklist: ChecklistRow[];
  mentorRemarks: string | null;
  returned: { reason: string; kind: string } | null;
  verified: { at: string; minutes: number } | null;
  sla: { state: string; label: string; dueAt: string; overdueMinutes: number } | null;
  consumption?: 'CONSUMED' | 'NOT_CONSUMED';
  /** Whether the class took place, and whether its paperwork is complete. The two are independent. */
  classStatus?: string;
  classStatusLabel?: string;
  documentation?: { status: string; label: string; missing: string[] };
  /** What still stops this class being verified, as the server counts it. */
  /** What the tutor still has to do before their pay for this class is recorded. It never stops the Mentor verifying. */
  blockers?: string[];
  /** The Mentor's own stages still to finish before the class can be verified. Sent with one class in full. */
  stagesMissing?: string[];
  /** The tutor's pay for this class. */
  tutorPay?: 'RECORDED' | 'WAITING_FOR_TUTOR' | 'WAITING_FOR_MENTOR' | 'NONE';
  warnings?: string[];
  history?: Array<{ kind: string; at: string; actorUserId: string | null; reason: string | null; from: string | null; to: string | null }>;
  adjustments?: Array<{ at: string; previousMinutes: number; newMinutes: number; deltaMinutes: number; reason: string; appliedToRecord: boolean }>;
}

export interface DailyData {
  date: string;
  student: { id: string; name: string };
  classes: ClassItem[];
  counts: Record<string, number>;
  canWork: boolean;
}

export const STATE_TONE: Record<ClassState, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  SCHEDULED: 'default', REMINDER_PENDING: 'info', REMINDER_SENT: 'info', AWAITING_TUTOR_UPDATE: 'warning', AWAITING_MENTOR_VERIFICATION: 'warning', RETURNED_FOR_CORRECTION: 'danger', VERIFIED: 'success', NOT_CONDUCTED: 'default', RESCHEDULED: 'info', CANCELLED: 'default',
};
/** The states a Mentor can filter by, in the order of a class's life. */
export const STATE_CHOICES: Array<[ClassState, string]> = [
  ['SCHEDULED', 'Scheduled'], ['REMINDER_PENDING', 'Reminder pending'], ['REMINDER_SENT', 'Reminder sent'], ['AWAITING_TUTOR_UPDATE', 'Awaiting tutor update'], ['AWAITING_MENTOR_VERIFICATION', 'Awaiting Mentor verification'],
  ['RETURNED_FOR_CORRECTION', 'Returned for correction'], ['VERIFIED', 'Verified'], ['NOT_CONDUCTED', 'Not conducted'], ['RESCHEDULED', 'Rescheduled'], ['CANCELLED', 'Cancelled'],
];

export const TUTOR_CONFIRMATION_LABELS: Record<ClassItem['tutorConfirmation'], string> = { ACKNOWLEDGED: 'Acknowledged by the tutor', SENT: 'Reminder sent, not acknowledged', NOT_SENT: 'No reminder sent' };
export const VERIFICATION_LABELS: Record<ClassItem['mentorVerification'], string> = { VERIFIED: 'Verified', NOT_CONDUCTED: 'Confirmed not conducted', PENDING: 'Not verified' };

export const ACTIVITIES: Array<[string, string]> = [
  ['EDUCATIONAL_GAMES', 'Educational games'], ['WORKSHEET', 'Worksheet'], ['PRACTICE_QUESTIONS', 'Practice questions'], ['READING', 'Reading activity'], ['WRITING', 'Writing activity'],
  ['REVISION', 'Revision'], ['QUIZ', 'Quiz'], ['PROBLEM_SOLVING', 'Problem solving'], ['GROUP_DISCUSSION', 'Group discussion'], ['PRACTICAL', 'Practical activity'],
  ['HOMEWORK', 'Homework'], ['PROJECT_WORK', 'Project work'], ['OTHER', 'Other'],
];
export const activityLabel = (code: string) => ACTIVITIES.find((a) => a[0] === code)?.[1] ?? code;
/** The first question of the class update. Each answer decides which fields follow. */
export const HELD_CHOICES: Array<[Exclude<UpdateDraft['held'], ''>, string]> = [['ON_TIME', 'Yes, on time'], ['OTHER_TIME', 'Yes, at a different time'], ['NOT_HELD', 'No, not conducted']];

export const timeLabel = (c: Pick<ClassItem, 'startMinute' | 'endMinute'>) => formatRange(c.startMinute, c.endMinute);
export const hoursText = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
};

// ─── The tutor's update, as it is being typed ────────────────────────────────────────────────────────────────────
export interface UpdateDraft {
  /** On time takes the scheduled times. Only a different time asks for the actual ones. */
  held: 'ON_TIME' | 'OTHER_TIME' | 'NOT_HELD' | '';
  actualStart: string;
  actualEnd: string;
  topicsCovered: string;
  notConductedReason: string;
  activities: string[];
  otherActivity: string;
  /** The one remark. The API keeps it as the evaluation remarks, which the monthly review reads. */
  remarks: string;
  portionsCompleted: string;
  homework: string;
  /** Why the update is sent again. Needed when an update was already submitted. */
  resubmitReason: string;
  resubmitting: boolean;
  expectedVersion: number | null;
}

/** An older update kept three remarks. They are joined into the one field, so nothing the tutor wrote is lost. */
const joinedRemarks = (u: ClassUpdate) => [...new Set([u.evaluationRemarks, u.coveredRemarks, u.classNotes].map((r) => r?.trim() ?? '').filter((r) => r && !/^none\.?$/i.test(r)))].join('\n');

/** A draft from what was already submitted, or an empty one. Nothing is filled in on the tutor's behalf. */
export function draftFromClass(c: Pick<ClassItem, 'update' | 'startMinute' | 'endMinute'>): UpdateDraft {
  const u = c.update;
  const onTime = u?.actualStartMinute === c.startMinute && u?.actualEndMinute === c.endMinute;
  return {
    held: u?.conducted === true ? (onTime ? 'ON_TIME' : 'OTHER_TIME') : u?.conducted === false ? 'NOT_HELD' : '',
    actualStart: u?.actualStartMinute != null && !onTime ? minutesToClock(u.actualStartMinute) : '',
    actualEnd: u?.actualEndMinute != null && !onTime ? minutesToClock(u.actualEndMinute) : '',
    topicsCovered: u?.topicsCovered ?? '',
    notConductedReason: u?.notConductedReason ?? '',
    activities: u?.activities ?? [],
    otherActivity: u?.otherActivity ?? '',
    remarks: u ? joinedRemarks(u) : '',
    portionsCompleted: u?.portionsCompleted ?? '',
    homework: u?.homework ?? '',
    resubmitReason: '',
    resubmitting: !!u,
    expectedVersion: u ? u.version ?? 1 : null,
  };
}

/** What is plainly missing, so the button can say so before asking the server. The server still decides. */
export function updateProblems(d: UpdateDraft): string[] {
  if (d.held === '') return ['say whether the class was conducted'];
  const out: string[] = [];
  if (d.held === 'NOT_HELD') {
    if (!d.notConductedReason.trim()) out.push('say why it was not conducted');
  } else {
    if (d.held === 'OTHER_TIME') {
      if (!d.actualStart || !d.actualEnd) out.push('the actual start and end times');
      else if (d.actualEnd <= d.actualStart) out.push('an end time after the start time');
    }
    if (!d.topicsCovered.trim()) out.push('the topics covered');
    if (!d.portionsCompleted.trim()) out.push('the portions completed');
    if (!d.homework.trim()) out.push('the homework, or None');
    if (d.activities.includes('OTHER') && !d.otherActivity.trim()) out.push('a description of the other activity');
    if (!d.remarks.trim()) out.push('your remarks');
  }
  if (d.resubmitting && !d.resubmitReason.trim()) out.push('what you changed');
  return out;
}

export function payloadOfUpdate(d: UpdateDraft, c: Pick<ClassItem, 'startMinute' | 'endMinute'>): Record<string, unknown> {
  const again = { ...(d.resubmitting ? { resubmitReason: d.resubmitReason } : {}), ...(d.expectedVersion !== null ? { expectedVersion: d.expectedVersion } : {}) };
  if (d.held === 'NOT_HELD') return { conducted: false, notConductedReason: d.notConductedReason, ...again };
  const times = d.held === 'ON_TIME' ? { actualStart: minutesToClock(c.startMinute), actualEnd: minutesToClock(c.endMinute) } : { actualStart: d.actualStart, actualEnd: d.actualEnd };
  return {
    ...again, conducted: true, ...times, topicsCovered: d.topicsCovered, portionsCompleted: d.portionsCompleted, homework: d.homework,
    activities: d.activities, otherActivity: d.activities.includes('OTHER') ? d.otherActivity : undefined, evaluationRemarks: d.remarks,
  };
}

export const toggleActivity = (list: readonly string[], code: string) => (list.includes(code) ? list.filter((a) => a !== code) : [...list, code]);

// ─── The tutor's earnings ────────────────────────────────────────────────────────────────────────────────────────
export interface EarningsData {
  from: string;
  to: string;
  verified: Array<{
    sessionId: string; date: string; subject: string; scheduledMinutes: number; actualMinutes: number | null; verifiedMinutes: number; estimatedAmount: number | null; currency: string | null;
    payroll: { period: string | null; runStatus: string | null; paymentStatus: string; amount: number; currency: string; paidAt: string | null } | null;
    finance: { statementNumber: string; period: string; statementStatus: string; currency: string; amount: number; paymentStatus: 'PAID' | 'PART_PAID' | 'UNPAID' } | null;
    adjustments: Array<{ at: string; deltaMinutes: number; reason: string; appliedToRecord: boolean }>;
  }>;
  pending: Array<{ sessionId: string; date: string; subject: string; scheduledMinutes: number; actualMinutes: number | null; status: string; pendingMinutes: number }>;
  totals: { verifiedMinutes: number; pendingMinutes: number; estimatedAmount: number; classesWithoutRate: number };
  note: string;
}
