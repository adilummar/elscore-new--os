/**
 * The Individual Learning Plan: one plan for every subject, all inside one learning period with one start and one end date
 * (owner request 2027-01-01). Pure rules, no database and no framework.
 *
 * The Mentor chooses both dates. A scheduled monthly review meeting is the latest the period may end, and its date is the end
 * date when none was chosen. Nothing else decides it: there is no 30 day default and no end of month default.
 */
import { isDateString, occursOn, datesBetween, addDays } from '../tutor/tutor-calendar';

import { PlanSubject } from './student-timetable';

export type OverallStatus = 'NOT_STARTED' | 'DRAFT' | 'PENDING_REVIEW_DATE' | 'READY_FOR_REVIEW' | 'APPROVED';
export type SubjectStatus = 'NOT_STARTED' | 'DRAFT' | 'PENDING_END_DATE' | 'COMPLETE';

export const TEXT_LIMIT = 2000;

export interface SubjectPlanFields {
  /** Plans written before 2027-01-01 had a description. It is no longer asked for, and is cleared when the plan is saved again. */
  description: string;
  objectives: string;
  topics: string;
  outcomes: string;
  startsOn: string | null;
  endsOn: string | null;
}

/** What the Mentor has to choose a plan for: a subject of the saved Stage 2 schedule. */
export interface EnrolledSubject {
  subjectId: string;
  subjectName: string;
  gradeName: string;
  /** The date the subject's classes start, from the saved schedule. */
  scheduleStart: string | null;
  /** The date of the first planned class, found from the schedule's own rule. The default start date of the plan. */
  firstClass: string | null;
}

/** The first date, within about two months of the schedule's start date, on which the schedule really has a class. */
export function firstClassDate(subject: Pick<PlanSubject, 'startDate' | 'frequency' | 'sessions'>): string | null {
  if (!subject.startDate) return null;
  const days = datesBetween(subject.startDate, addDays(subject.startDate, 62));
  for (const date of days) {
    if (subject.sessions.some((s) => occursOn({ dayNumber: s.dayNumber, frequency: subject.frequency, week: s.week, occurrences: s.occurrences, startDate: subject.startDate, endDate: null }, date))) return date;
  }
  return null;
}

export function enrolledFrom(subjects: readonly PlanSubject[]): EnrolledSubject[] {
  return subjects.map((s) => ({ subjectId: s.subjectId, subjectName: s.subjectName, gradeName: s.gradeName, scheduleStart: s.startDate, firstClass: firstClassDate(s) }));
}

// ─── Checking what the Mentor typed ──────────────────────────────────────────────────────────────────────────────
export interface PlanTexts { objectives: string; topics: string; outcomes: string }
export interface CheckedPlan { startsOn: string; endsOn: string | null; subjects: Array<PlanTexts & { subjectId: string }> }
export type Checked = { ok: true; value: CheckedPlan } | { ok: false; message: string };

const text = (v: unknown): string | null => (v === undefined || v === null ? '' : typeof v === 'string' ? v.trim() : null);

/**
 * Checks the whole plan: the two dates of the learning period and the texts of each subject. Texts may still be empty, so the Mentor can
 * save unfinished work; readinessProblems says what is missing before the plan can be approved.
 */
export function checkPlan(raw: unknown, ctx: { enrolled: ReadonlyArray<Pick<EnrolledSubject, 'subjectId' | 'subjectName'>>; meetingDate: string | null }): Checked {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, message: 'Send the learning plan.' };
  const r = raw as Record<string, unknown>;
  const startsOn = r.startsOn;
  if (typeof startsOn !== 'string' || !isDateString(startsOn)) return { ok: false, message: 'Choose the start date of the plan.' };
  const given = r.endsOn === undefined || r.endsOn === null || r.endsOn === '' ? null : r.endsOn;
  if (given !== null && (typeof given !== 'string' || !isDateString(given))) return { ok: false, message: 'Choose a real end date for the plan.' };
  if (ctx.meetingDate && startsOn > ctx.meetingDate) return { ok: false, message: `The plan cannot start after the monthly review meeting on ${ctx.meetingDate}.` };
  const endsOn = given ?? ctx.meetingDate;
  if (endsOn && endsOn < startsOn) return { ok: false, message: 'The end date cannot be earlier than the start date.' };
  if (endsOn && ctx.meetingDate && endsOn > ctx.meetingDate) return { ok: false, message: `The plan cannot end after the monthly review meeting on ${ctx.meetingDate}. Move the meeting first.` };

  if (!Array.isArray(r.subjects)) return { ok: false, message: 'Send the subjects of the plan.' };
  const subjects: CheckedPlan['subjects'] = [];
  for (const item of r.subjects as unknown[]) {
    const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const known = ctx.enrolled.find((e) => e.subjectId === s.subjectId);
    if (!known) return { ok: false, message: "A subject is not in the student's saved schedule, so it has no learning plan." };
    if (subjects.some((x) => x.subjectId === known.subjectId)) return { ok: false, message: `${known.subjectName} was sent twice.` };
    const objectives = text(s.objectives);
    const topics = text(s.topics);
    const outcomes = text(s.outcomes);
    if (objectives === null || topics === null || outcomes === null) return { ok: false, message: 'The objectives, topics and expected outcome must be text.' };
    for (const [label, value] of [['objectives', objectives], ['topics', topics], ['expected outcome', outcomes]] as const) {
      if (value.length > TEXT_LIMIT) return { ok: false, message: `${known.subjectName}: the ${label} must be ${TEXT_LIMIT} characters or fewer.` };
    }
    subjects.push({ subjectId: known.subjectId, objectives, topics, outcomes });
  }
  return { ok: true, value: { startsOn, endsOn, subjects } };
}

/** The one start and end date of the plan. Before anything is saved: the earliest first class, and the review meeting. */
export function planPeriod(enrolled: readonly EnrolledSubject[], plans: ReadonlyMap<string, SubjectPlanFields>, meetingDate: string | null): { startsOn: string | null; endsOn: string | null } {
  const sorted = (list: Array<string | null | undefined>) => list.filter((d): d is string => !!d).sort();
  const rows = [...plans.values()];
  return {
    startsOn: sorted(rows.map((p) => p.startsOn))[0] ?? sorted(enrolled.map((s) => s.firstClass ?? s.scheduleStart))[0] ?? null,
    endsOn: sorted(rows.map((p) => p.endsOn)).pop() ?? meetingDate,
  };
}

/** What a subject plan still needs, in words. A plan from before the description was dropped counts as written. */
export function missingTexts(plan: PlanTexts & { description?: string }): string[] {
  if (plan.description?.trim()) return [];
  return ([['objectives', plan.objectives], ['topics', plan.topics], ['expected outcome', plan.outcomes]] as const).filter(([, v]) => !v.trim()).map(([label]) => label);
}

/** Is this a date the next phase may schedule the meeting on? It cannot fall before a subject's plan has started. */
export function meetingDateProblem(date: unknown, plannedStarts: readonly string[]): string | null {
  if (typeof date !== 'string' || !isDateString(date)) return 'Choose a real meeting date, written like 2026-12-10.';
  const latest = [...plannedStarts].sort().pop();
  if (latest && date < latest) return `The monthly review meeting cannot be before ${latest}, when a subject plan starts.`;
  return null;
}

// ─── Status ──────────────────────────────────────────────────────────────────────────────────────────────────────
export function subjectStatus(plan: SubjectPlanFields | null | undefined): SubjectStatus {
  if (!plan || (!plan.description.trim() && missingTexts(plan).length === 3)) return 'NOT_STARTED';
  if (missingTexts(plan).length > 0 || !plan.startsOn) return 'DRAFT';
  if (!plan.endsOn) return 'PENDING_END_DATE';
  return 'COMPLETE';
}

export interface OverallInput {
  enrolled: readonly EnrolledSubject[];
  plans: ReadonlyMap<string, SubjectPlanFields>;
  planStatus: 'DRAFT' | 'READY_FOR_REVIEW' | 'APPROVED' | null;
}

/**
 * The status of the whole plan. It is not complete until every enrolled subject has its own complete plan: another
 * subject's plan never counts for it, and a subject added after approval takes the plan out of Approved.
 */
export function overallStatus({ enrolled, plans, planStatus }: OverallInput): OverallStatus {
  if (enrolled.length === 0 || [...plans.keys()].length === 0) return 'NOT_STARTED';
  const states = enrolled.map((s) => subjectStatus(plans.get(s.subjectId)));
  if (states.some((s) => s === 'NOT_STARTED' || s === 'DRAFT')) return 'DRAFT';
  if (states.some((s) => s === 'PENDING_END_DATE')) return 'PENDING_REVIEW_DATE';
  if (planStatus === 'APPROVED') return 'APPROVED';
  if (planStatus === 'READY_FOR_REVIEW') return 'READY_FOR_REVIEW';
  return 'DRAFT';
}

/** Why the plan cannot be marked ready or approved yet, in words. Empty when it can. */
export function readinessProblems(enrolled: readonly EnrolledSubject[], plans: ReadonlyMap<string, SubjectPlanFields>): string[] {
  const out: string[] = [];
  if (enrolled.length === 0) return ['There are no subjects in the saved schedule yet.'];
  for (const s of enrolled) {
    const plan = plans.get(s.subjectId);
    if (!plan || subjectStatus(plan) === 'NOT_STARTED') out.push(`${s.subjectName}: no learning plan yet.`);
    else if (missingTexts(plan).length > 0) out.push(`${s.subjectName}: write the ${missingTexts(plan).join(' and the ')}.`);
  }
  const written = enrolled.map((s) => plans.get(s.subjectId)).filter((p): p is SubjectPlanFields => !!p);
  if (written.some((p) => !p.startsOn)) out.push('Set the start date.');
  if (written.length === 0 || written.some((p) => !p.endsOn)) out.push('Set the end date.');
  return out;
}

// ─── Following the meeting date ──────────────────────────────────────────────────────────────────────────────────
/**
 * The end date after the meeting date changes. A plan that ended on the old meeting date, or that had no end date, ends on the new
 * one. An earlier end the Mentor chose is kept unless it is now later than the meeting. Cancelling the meeting keeps the date.
 */
export function syncedEndDate(current: string | null, previousMeeting: string | null, nextMeeting: string | null): string | null {
  if (!nextMeeting) return current;
  if (current === null || current === previousMeeting || current > nextMeeting) return nextMeeting;
  return current;
}

export interface PlanSnapshot {
  status: string;
  endsOn: string | null;
  reviewMeetingId: string | null;
  subjects: Array<SubjectPlanFields & { subjectId: string }>;
}

export const sameFields = (a: SubjectPlanFields, b: SubjectPlanFields) =>
  a.description === b.description && a.objectives === b.objectives && a.topics === b.topics && a.outcomes === b.outcomes && a.startsOn === b.startsOn && a.endsOn === b.endsOn;

/** Which fields differ, by name, for the history. */
export function changedFields(before: SubjectPlanFields | null, after: SubjectPlanFields): string[] {
  if (!before) return ['created'];
  return (['description', 'objectives', 'topics', 'outcomes', 'startsOn', 'endsOn'] as const).filter((k) => before[k] !== after[k]);
}
