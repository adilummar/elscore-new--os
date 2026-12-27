import type { ClassItem } from '../mentoring/class-view';
import type { ExamItem } from '../mentoring/exam-view';
import { tutorConsumed } from '../mentoring/consumption-view';
import { stepsLeft } from './class-updates-view';

/** So many done out of so many. */
export interface Share { done: number; of: number }
export interface StudentRow { id: string; student: string; subject: string; classes: number; minutes: number }
export interface Performance { classes: number; minutes: number; updates: Share; steps: Share; exams: Share; students: StudentRow[] }

/** A class the tutor owes work on: it is over, and it was neither cancelled nor reported as not held. */
const isDue = (c: ClassItem) =>
  c.state === 'VERIFIED' || c.state === 'AWAITING_TUTOR_UPDATE' || ((c.state === 'AWAITING_MENTOR_VERIFICATION' || c.state === 'RETURNED_FOR_CORRECTION') && c.update?.conducted !== false);

const share = <T,>(list: readonly T[], done: (item: T) => boolean): Share => ({ done: list.filter(done).length, of: list.length });

/**
 * The tutor's own month, counted from their classes and exams. Reviews and complaints about the tutor are internal, so they are
 * never part of this (owner decision). A class counts as taught once the Mentor verified it.
 */
export function performanceOf(classes: readonly ClassItem[], exams: readonly ExamItem[]): Performance {
  const due = classes.filter(isDue);
  const taught = classes.filter((c) => c.state === 'VERIFIED' && (c.verified?.minutes ?? 0) > 0);
  const students = new Map<string, StudentRow>();
  for (const c of taught) {
    const id = `${c.activationId}-${c.subjectId}`;
    const row = students.get(id) ?? { id, student: c.studentName, subject: c.subjectName, classes: 0, minutes: 0 };
    students.set(id, { ...row, classes: row.classes + 1, minutes: row.minutes + (c.verified?.minutes ?? 0) });
  }
  return {
    classes: taught.length,
    minutes: taught.reduce((n, c) => n + (c.verified?.minutes ?? 0), 0),
    updates: share(due, (c) => !!c.update && c.state !== 'RETURNED_FOR_CORRECTION'),
    steps: share(due, (c) => tutorConsumed(c) || (c.state !== 'RETURNED_FOR_CORRECTION' && stepsLeft(c).length === 0)),
    exams: share(exams.filter((e) => e.conducted === true), (e) => e.items.some((i) => i.kind === 'TUTOR_EVALUATION' && i.status === 'DONE')),
    students: [...students.values()].sort((a, b) => b.minutes - a.minutes || a.student.localeCompare(b.student)),
  };
}

export const percentOf = (s: Share) => (s.of === 0 ? 0 : Math.round((s.done / s.of) * 100));
