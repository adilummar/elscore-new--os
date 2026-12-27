import type { ClassItem } from '@/app/(app)/mentoring/class-view';
import type { ExamItem } from '@/app/(app)/mentoring/exam-view';

/** How far back the home looks for class updates the tutor still owes, and how far ahead for exams. */
export const LOOK_BACK_DAYS = 14;
export const LOOK_AHEAD_DAYS = 7;

export const CLASS_UPDATES_HREF = '/tutor-portal/class-updates';
export const EXAMS_HREF = '/tutor-portal/exams';
export const EARNINGS_HREF = '/tutor-portal/earnings';

export interface TodoItem {
  id: string;
  title: string;
  detail: string;
  /** The page where the tutor does it. */
  href: string;
  /** Red only for work the Mentor sent back; everything else that waits on the tutor is amber. */
  tone: 'danger' | 'warning';
}

/**
 * What waits on the tutor, worst first: updates the Mentor returned, then class updates not sent yet (oldest first), then exam
 * papers to confirm and exams to evaluate. A class that is still to come never shows here.
 */
export function tutorTodo(classes: readonly ClassItem[], exams: readonly ExamItem[]): TodoItem[] {
  const returned: TodoItem[] = [];
  const updates: TodoItem[] = [];
  for (const c of [...classes].sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute)) {
    if (c.state === 'RETURNED_FOR_CORRECTION') {
      returned.push({ id: `returned-${c.key}`, title: `Correct the update for ${c.studentName}, ${c.subjectName}`, detail: c.returned?.reason ? `Sent back: ${c.returned.reason}` : 'Sent back by the Mentor', tone: 'danger', href: CLASS_UPDATES_HREF });
    } else if (c.state === 'AWAITING_TUTOR_UPDATE') {
      updates.push({ id: `update-${c.key}`, title: `Send the class update for ${c.studentName}, ${c.subjectName}`, detail: c.sla?.label ?? `Class on ${c.date}`, tone: 'warning', href: CLASS_UPDATES_HREF });
    }
  }
  const examWork: TodoItem[] = [];
  for (const e of exams) {
    if (e.conducted !== true) continue;
    const receipt = e.items.find((i) => i.kind === 'TUTOR_RECEIPT');
    const evaluation = e.items.find((i) => i.kind === 'TUTOR_EVALUATION');
    if (receipt?.status !== 'DONE') examWork.push({ id: `receipt-${e.id}`, title: `Confirm you received the ${e.subjectName} paper of ${e.studentName}`, detail: `Exam on ${e.date}`, tone: 'warning', href: EXAMS_HREF });
    else if (evaluation?.status !== 'DONE') examWork.push({ id: `evaluate-${e.id}`, title: `Evaluate the ${e.subjectName} exam of ${e.studentName}`, detail: `Exam on ${e.date}`, tone: 'warning', href: EXAMS_HREF });
  }
  return [...returned, ...updates, ...examWork];
}

/** Today's classes in time order, cancelled ones last. */
export function classesOn(classes: readonly ClassItem[], day: string): ClassItem[] {
  return classes
    .filter((c) => c.date === day)
    .sort((a, b) => Number(a.state === 'CANCELLED') - Number(b.state === 'CANCELLED') || a.startMinute - b.startMinute);
}

/** Minutes as hours for a tile: "6 h", "1.5 h". */
export const hoursOf = (minutes: number) => `${Math.round((minutes / 60) * 10) / 10} h`;
