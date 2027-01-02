/**
 * What the monthly review screens show and how what is typed is turned into a request. The API decides every state, date, result
 * and completion rule; this file only arranges what it sent and checks the obvious before asking. Dates stay plain text.
 */
import { formatClock, formatRange } from './tutor-availability';

export type MeetingState = 'NOT_SCHEDULED' | 'SCHEDULED' | 'RESCHEDULED' | 'NOT_CONDUCTED' | 'REVIEW_IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type GoalResult = 'YES' | 'PARTIALLY' | 'NO';

export interface Tally { total: number; yes: number; partially: number; no: number; unevaluated: number; percent: number | null; result: GoalResult | null }
export interface ReviewGoal { id: string; source: string; goal: string; expectedOutcome: string | null; actualProgress: string | null; result: GoalResult | null; evidence: string | null; improvementAreas: string | null; remainingGaps: string | null; evaluatedAt: string | null }
export interface ReviewSubject {
  subjectId: string;
  subjectName: string;
  planStart: string | null;
  planEnd: string | null;
  plan: { description: string; objectives: string; topics: string; outcomes: string };
  goals: ReviewGoal[];
  tally: Tally;
  improvementAreas: Array<{ id: string; area: string }>;
  tutorObservation: { note: string; recordedAt: string } | null;
  tutorFeedback: Array<{ source: string; date: string; text: string }>;
  examAverage: number | null;
  nextPlan: { kind: string; description: string; objectives: string; topics: string; outcomes: string } | null;
}
export interface ReviewExam {
  id: string; subjectId: string; subjectName: string; date: string; kind: string; title: string; conducted: boolean | null; marksObtained: number | null; maxMarks: number | null; percentage: number | null;
  chapters: string[]; portion: string | null; weaknesses: string | null; topicsToImprove: string | null; tutorSuggestions: string | null; mentorRemarks: string | null;
}
export interface ChecklistRow { key: string; label: string; done: boolean; detail: string }

export interface ReviewData {
  student: { id: string; name: string };
  mentorName: string | null;
  canWork: boolean;
  /** The Mentor may book the first review meeting, also while the student is in the learning plan stage. Absent from an older API. */
  canSchedule?: boolean;
  period: { planId: string | null; planStatus: string | null; start: string | null; end: string | null };
  meeting: null | {
    id: string; state: MeetingState; stateLabel: string; date: string; originalDate: string; startMinute: number | null; endMinute: number | null; status: string; conducted: boolean | null; notConductedReason: string | null;
    actual: { date: string; startMinute: number; endMinute: number } | null; attendees: string[]; participation: string | null; participationNote: string | null; examsReviewed: { at: string; note: string | null } | null; completedAt: string | null; nextPlanApproved: { at: string } | null;
  };
  exams: { items: ReviewExam[]; message: string | null; warnings: string[] };
  subjects: ReviewSubject[];
  overall: Tally;
  remarks: Record<string, string | null>;
  postMeeting: Record<string, string | null>;
  generalAreas: Array<{ id: string; area: string }>;
  checklist: ChecklistRow[];
  problems: string[];
  canComplete: boolean;
  previous: Array<{ meetingId: string; periodStart: string | null; periodEnd: string | null; date: string; completedAt: string | null }>;
  history?: Array<{ kind: string; at: string; actorUserId: string | null; reason: string | null; payload: unknown }>;
  notice: string | null;
}

export const MEETING_TONE: Record<MeetingState, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  NOT_SCHEDULED: 'default', SCHEDULED: 'info', RESCHEDULED: 'info', NOT_CONDUCTED: 'danger', REVIEW_IN_PROGRESS: 'warning', COMPLETED: 'success', CANCELLED: 'default',
};
export const RESULT_CHOICES: Array<[GoalResult, string]> = [['YES', 'Yes'], ['PARTIALLY', 'Partially'], ['NO', 'No']];
export const resultLabel = (r: GoalResult | null) => (r === null ? 'Not evaluated' : RESULT_CHOICES.find((c) => c[0] === r)?.[1] ?? r);
export const PARTICIPATION_CHOICES: Array<[string, string]> = [['FULL', 'Parent attended the whole meeting'], ['PARTIAL', 'Parent attended part of the meeting'], ['NONE', 'Parent did not attend']];
/** The same answers, short enough for buttons under the words "Parent attended". */
export const PARTICIPATION_SHORT: Array<[string, string]> = [['FULL', 'Whole meeting'], ['PARTIAL', 'Part of it'], ['NONE', 'Did not attend']];
export const NEXT_PLAN_KIND_CHOICES: Array<[string, string]> = [['NEW', 'New goals'], ['CONTINUED', 'Continued goals'], ['REVISED', 'Revised goals']];

export const REMARK_FIELDS: Array<[string, string]> = [['whatImproved', 'What improved'], ['mentorObservations', 'Mentor observations']];
export const EXPECTATION_FIELDS: Array<[string, string]> = [
  ['expHomePractice', 'Home practice'], ['expParentInvolvement', 'Parent involvement'], ['expStudyRoutine', 'Study routine'], ['expAttendanceSupport', 'Attendance support'], ['expOther', 'Other commitments'],
];
export const POST_MEETING_FIELDS: Array<[string, string]> = [
  ['parentCommunicated', 'What the parent communicated'], ['parentConcerns', 'Parent concerns'], ['parentFeedback', 'Parent feedback'], ['agreedActions', 'Agreed actions'],
  ['additionalSupport', 'Additional support required'], ['parentCommitments', 'Parent commitments'], ['followUp', 'Follow-up requirements'],
];

/** "5:00 PM to 6:00 PM", or "starts 5:00 PM" when only a start time was set. */
export const timeLabel = (start: number | null, end: number | null) => (start === null ? 'No time set' : end === null ? `starts ${formatClock(start)}` : formatRange(start, end));
export const percentLabel = (p: number | null) => (p === null ? 'Not available' : `${p}%`);

/** How a subject is going, in words, from its separate goals. Nothing is said for a goal that has not been evaluated. */
export function tallyText(t: Tally): string {
  if (t.total === 0) return 'No goals yet';
  const parts = [t.yes && `${t.yes} achieved`, t.partially && `${t.partially} partly`, t.no && `${t.no} not achieved`, t.unevaluated && `${t.unevaluated} not evaluated`].filter(Boolean);
  return parts.join(', ');
}

// ─── A goal, as it is being typed ───────────────────────────────────────────────────────────────────────────────
export interface GoalDraft { goal: string; expectedOutcome: string; actualProgress: string; result: GoalResult | ''; evidence: string; improvementAreas: string; remainingGaps: string }
export const emptyGoalDraft = (): GoalDraft => ({ goal: '', expectedOutcome: '', actualProgress: '', result: '', evidence: '', improvementAreas: '', remainingGaps: '' });
export const draftOfGoal = (g: ReviewGoal): GoalDraft => ({ goal: g.goal, expectedOutcome: g.expectedOutcome ?? '', actualProgress: g.actualProgress ?? '', result: g.result ?? '', evidence: g.evidence ?? '', improvementAreas: g.improvementAreas ?? '', remainingGaps: g.remainingGaps ?? '' });
export const payloadOfGoal = (d: GoalDraft): Record<string, unknown> => ({ goal: d.goal, expectedOutcome: d.expectedOutcome, actualProgress: d.actualProgress, result: d.result || undefined, evidence: d.evidence, improvementAreas: d.improvementAreas, remainingGaps: d.remainingGaps });
/** What is plainly missing for the goal to count as evaluated. The server decides. */
export function goalProblems(d: GoalDraft): string[] {
  const out: string[] = [];
  if (!d.goal.trim()) out.push('the planned goal');
  if (!d.result) out.push('whether it was achieved');
  if (!d.actualProgress.trim()) out.push('the actual progress');
  return out;
}

// ─── The meeting details, as they are being typed ───────────────────────────────────────────────────────────────
export interface ActualDraft { actualDate: string; start: string; end: string; who: string[]; others: string; participation: string; participationNote: string }
/** The people who can be ticked. The parent is not among them: the answer about the parent adds them. */
export const ATTENDEE_CHOICES: readonly string[] = ['Mentor', 'Student', 'Tutor'];
const PARENT = 'Parent';
export function attendeesOf(d: Pick<ActualDraft, 'who' | 'others' | 'participation'>): string[] {
  const others = d.others.split(/[\n,]/).map((a) => a.trim()).filter(Boolean);
  const parentCame = d.participation === 'FULL' || d.participation === 'PARTIAL';
  const named = others.some((o) => /\b(parent|mother|father|guardian)\b/i.test(o));
  return [...ATTENDEE_CHOICES.filter((a) => d.who.includes(a)), ...(parentCame && !named ? [PARENT] : []), ...others];
}
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const draftOfActual = (m: NonNullable<ReviewData['meeting']>): ActualDraft => ({
  // Before anything is recorded the scheduled day and times are filled in, and the Mentor is ticked. The Mentor checks them and saves.
  actualDate: m.actual?.date ?? m.date, start: m.actual ? clock(m.actual.startMinute) : m.startMinute === null ? '' : clock(m.startMinute), end: m.actual ? clock(m.actual.endMinute) : m.endMinute === null ? '' : clock(m.endMinute),
  who: m.attendees.length > 0 ? ATTENDEE_CHOICES.filter((a) => m.attendees.includes(a)) : ['Mentor'], others: m.attendees.filter((a) => !ATTENDEE_CHOICES.includes(a) && a !== PARENT).join(', '),
  participation: m.participation ?? '', participationNote: m.participationNote ?? '',
});
/** One press for the usual lengths. Nothing is filled in until the Mentor presses one. */
export const MEETING_LENGTHS: Array<[number, string]> = [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 hour']];
/** The end time so many minutes after the start, or null when that is past midnight. */
export function endAfter(start: string, minutes: number): string | null {
  const [h, m] = start.split(':').map(Number);
  const end = h * 60 + m + minutes;
  return Number.isFinite(end) && end < 24 * 60 ? clock(end) : null;
}
export function actualProblems(d: ActualDraft): string[] {
  const out: string[] = [];
  if (!d.actualDate) out.push('the date the meeting was held');
  if (!d.start || !d.end) out.push('the start and end times');
  else if (d.end <= d.start) out.push('an end time after the start time');
  if (attendeesOf(d).length === 0) out.push('who attended');
  if (!d.participation) out.push('whether the parent took part');
  return out;
}
export const payloadOfActual = (d: ActualDraft): Record<string, unknown> => ({ actualDate: d.actualDate, start: d.start, end: d.end, attendees: attendeesOf(d), participation: d.participation, participationNote: d.participationNote });

// ─── The next plan of a subject, as it is being typed ───────────────────────────────────────────────────────────
export interface NextPlanDraft { kind: string; description: string; objectives: string; topics: string; outcomes: string }
export const draftOfNextPlan = (s: ReviewSubject): NextPlanDraft => ({
  kind: s.nextPlan?.kind ?? 'CONTINUED', description: '', objectives: [s.nextPlan?.description, s.nextPlan?.objectives].filter((t) => t?.trim()).join('\n'), topics: s.nextPlan?.topics ?? '', outcomes: s.nextPlan?.outcomes ?? '',
});
export const nextPlanProblems = (d: NextPlanDraft) => ([['objectives', d.objectives], ['topics', d.topics], ['expected outcome', d.outcomes]] as const).filter(([, v]) => !v.trim()).map(([label]) => label);

// ─── The parts of the review, one line each ─────────────────────────────────────────────────────────────────────
export type ReviewPart = 'exams' | 'goals' | 'areas' | 'parent' | 'observations' | 'next';
export interface ReviewPartRow { key: ReviewPart; title: string; done: boolean; note: string | null }
const PARTS: Array<[ReviewPart, string, string[]]> = [
  ['exams', 'Exams', ['EXAMS_REVIEWED']], ['goals', 'Goals', ['GOALS_EVALUATED']], ['areas', 'Areas to improve', ['IMPROVEMENT_AREAS']], ['parent', 'Parent', ['PARENT_RECORDED']],
  ['observations', 'Observations', ['OBSERVATIONS']], ['next', 'Next learning plan', ['NEXT_PLAN', 'NEXT_PLAN_APPROVED']],
];
/** The server's completion checklist as the lines of the page. A line is done only when the server says all of it is. */
export function reviewParts(d: Pick<ReviewData, 'checklist' | 'exams' | 'overall'>): ReviewPartRow[] {
  const row = (key: string) => d.checklist.find((c) => c.key === key);
  return PARTS.map(([key, title, keys]) => {
    const open = keys.filter((k) => !row(k)?.done);
    const count = d.exams.items.length;
    const doneNote = key === 'exams' ? (count === 0 ? 'No exams' : `${count} ${count === 1 ? 'exam' : 'exams'}`) : key === 'goals' ? tallyText(d.overall) : null;
    return { key, title, done: open.length === 0, note: open.length === 0 ? doneNote : row(open[0])?.detail ?? null };
  });
}
/** The meeting was held and its details are saved. */
export const meetingRecorded = (d: Pick<ReviewData, 'checklist'>) => ['CONDUCTED', 'ACTUAL_TIME'].every((k) => d.checklist.find((c) => c.key === k)?.done === true);

/** Only what was changed, so a save never touches the other texts. */
export const changedFields = (before: Record<string, string>, after: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(after).filter(([k, v]) => v.trim() !== (before[k] ?? '').trim()));
export const sameDraft = <T extends object>(a: T, b: T) => (Object.keys(a) as Array<keyof T>).every((k) => String(a[k]).trim() === String(b[k]).trim());

/** The first day of the next learning period, shown before the review is completed. It is the day after the meeting date. */
export function dayAfter(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}
