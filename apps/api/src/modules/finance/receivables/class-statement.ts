/**
 * The class statement a parent asks for: every class taken between two dates, with its day, time, subject, tutor and length.
 * Only classes the Mentor verified are on it, so its total is the same class time the bills and the hours balance use.
 */
export interface StatementClass {
  /** YYYY-MM-DD, the UAE day of the class. */
  date: string;
  startMinute: number;
  endMinute: number;
  subject: string;
  tutor: string;
  minutes: number;
}

export interface ClassStatement {
  student: { name: string; businessId: string; grade: string | null };
  parentName: string | null;
  from: string | null;
  to: string;
  classes: StatementClass[];
  totalMinutes: number;
  /** Each subject with its classes and time, most time first. */
  subjects: Array<{ subject: string; classes: number; minutes: number }>;
}

export interface VerifiedSession {
  date: string;
  startMinute: number;
  endMinute: number;
  /** What the tutor reported, and what the Mentor corrected it to. */
  actualStartMinute: number | null;
  actualEndMinute: number | null;
  mentorActualStartMinute: number | null;
  mentorActualEndMinute: number | null;
}

/** The time the class really took place: the Mentor's correction, else the tutor's report, else the scheduled time. */
export function heldTime(s: VerifiedSession): { startMinute: number; endMinute: number } {
  const pairs: Array<[number | null, number | null]> = [
    [s.mentorActualStartMinute, s.mentorActualEndMinute],
    [s.actualStartMinute, s.actualEndMinute],
  ];
  for (const [start, end] of pairs) if (start !== null && end !== null) return { startMinute: start, endMinute: end };
  return { startMinute: s.startMinute, endMinute: s.endMinute };
}

/** "1 h 30 min", "2 h", "45 min". */
export function lengthText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ');
}

export function sortClasses(classes: StatementClass[]): StatementClass[] {
  return [...classes].sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
}

export function subjectTotals(classes: StatementClass[]): ClassStatement['subjects'] {
  const by = new Map<string, { subject: string; classes: number; minutes: number }>();
  for (const c of classes) {
    const row = by.get(c.subject) ?? { subject: c.subject, classes: 0, minutes: 0 };
    row.classes += 1;
    row.minutes += c.minutes;
    by.set(c.subject, row);
  }
  return [...by.values()].sort((a, b) => b.minutes - a.minutes || a.subject.localeCompare(b.subject));
}
