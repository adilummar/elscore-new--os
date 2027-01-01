/** Pure helpers for the Subjects panel of the Student information step. No React, so they are tested directly. */
import { HoursPeriod, agreedLabel, toMonthly } from '@/lib/agreed-hours';
import { FREQUENCY_LABELS, clock12, formatMinutes, sessionLabel } from './subject-schedule';
import type { SubjectSchedule } from './subject-schedule';

export interface SubjectLine {
  key: string;
  subjectId: string | null;
  subject: string;
  grade: string;
  hoursText: string;
  /** Monthly hours, 0 when not set. */
  hours: number;
  addedByMentor: boolean;
  /** "From Sales", "Added by Maya, 20 Nov 2026", or "Added by Sales, 28 Dec 2026" when Sales added it after the handover. */
  origin: string;
  /** Added after the handover, by the Mentor or by Sales. */
  addedLater: boolean;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function dayText(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The student's subjects from the handover: what Sales entered and what the Mentor added since. A missing hours figure is said, never shown as 0. */
export function subjectLines(raw: unknown): SubjectLine[] {
  if (!Array.isArray(raw)) return [];
  const out: SubjectLine[] = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const r = item as Record<string, unknown>;
    const subject = text(r.subject);
    if (!subject) return;
    const hours = r.monthlyHours === null || r.monthlyHours === undefined ? NaN : Number(r.monthlyHours);
    const added = r.addedByMentor === true;
    const who = text(r.addedByName);
    const when = typeof r.addedAt === 'string' ? dayText(r.addedAt) : '';
    out.push({
      key: text(r.requirementId) || `${subject}-${index}`,
      subjectId: text(r.subjectId) || null,
      subject,
      grade: text(r.grade),
      hoursText: agreedLabel(hours, r.hoursPeriod) ?? 'Hours not set',
      hours: Number.isFinite(hours) && hours > 0 ? hours : 0,
      addedByMentor: added,
      origin: added ? `Added by ${who || 'the Mentor'}${when ? `, ${when}` : ''}` : when ? `Added by Sales, ${when}` : 'From Sales',
      addedLater: added || !!when,
    });
  });
  return out;
}

/** Why the Add subject form cannot be submitted yet, or null when it can. */
export function subjectProblem(subjectId: string, hours: string, period: HoursPeriod = 'MONTHLY'): string | null {
  if (!subjectId) return 'Choose a subject.';
  const n = Number(hours);
  const monthly = toMonthly(n, period);
  if (hours.trim() === '' || !Number.isFinite(n) || n <= 0) return 'Enter the hours agreed with the parent.';
  if (monthly > 200) return 'Hours a month cannot be more than 200.';
  return null;
}

/** The grade and hours under a subject's name. "Hours not set" is left out once a schedule is saved: the schedule line shows its hours. */
export function cardDetail(line: Pick<SubjectLine, 'grade' | 'hours' | 'hoursText'>, hasSchedule: boolean): string {
  return [line.grade, line.hours > 0 || !hasSchedule ? line.hoursText : ''].filter(Boolean).join(', ');
}

export type SubjectState = 'ready' | 'needs-review' | 'needs-tutor' | 'needs-schedule' | 'needs-both';

/** Where a subject stands: it needs a schedule before a tutor can be chosen, and both before classes can start. */
export function subjectState(hasTutor: boolean, hasSchedule: boolean, tutorNeedsReview = false): { key: SubjectState; label: string } {
  if (hasTutor && hasSchedule && tutorNeedsReview) return { key: 'needs-review', label: 'Tutor needs review' };
  if (hasTutor && hasSchedule) return { key: 'ready', label: 'Ready' };
  if (hasSchedule) return { key: 'needs-tutor', label: 'Needs a tutor' };
  if (hasTutor) return { key: 'needs-schedule', label: 'Needs a schedule' };
  return { key: 'needs-both', label: 'To set up' };
}

/** One short line for a card: "Weekly: Mon 5:00 PM to 6:00 PM, Wed 5:00 PM to 6:00 PM". The subject and grade are already on the card, so they are not repeated. */
export function scheduleLine(plan: Pick<SubjectSchedule, 'frequency' | 'sessions' | 'totalMinutes'>): string {
  const times = plan.sessions.map((x) => {
    const day = sessionLabel(x, plan.frequency);
    const range = x.start ? ` ${clock12(x.start)}${x.end ? ` to ${clock12(x.end)}` : ''}` : '';
    return `${day}${range}`;
  });
  const head = `${FREQUENCY_LABELS[plan.frequency]}, ${formatMinutes(plan.totalMinutes)}${plan.frequency === 'WEEKLY' ? ' a week' : plan.frequency === 'BIWEEKLY' ? ' per two weeks' : ' a month'}`;
  return times.length ? `${head}: ${times.join(', ')}` : head;
}

/** "2 of 6 ready · 36 h a month". With no hours set anywhere the total is left out rather than shown as 0. */
export function subjectsSummary(list: Array<{ hours: number }>, ready: number): string {
  const total = list.reduce((sum, l) => sum + l.hours, 0);
  const ready_ = `${ready} of ${list.length} ready`;
  return total > 0 ? `${ready_} · ${Math.round(total * 100) / 100} h a month` : ready_;
}
