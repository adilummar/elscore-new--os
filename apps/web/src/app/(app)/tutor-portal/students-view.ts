import { formatDate } from '../mentoring/learning-plan-view';
import type { ChipTone } from '../mentoring/mentoring-ui';
import { dayLabel } from '../mentoring/timetable-view';
import { formatRange } from '../mentoring/tutor-availability';

export type StudentStatus = 'ACTIVE' | 'STARTING' | 'PAUSED' | 'STOPPED';
export interface NextClass { subjectId: string; subjectName: string; date: string; startMinute: number; endMinute: number }
export interface StudentRow { id: string; name: string; grade: string | null; curriculum: string | null; status: StudentStatus; subjects: Array<{ id: string; name: string }>; nextClass: NextClass | null }
export interface ClassTime { dayOfWeek: number; frequency: string; week: number | null; occurrences: string[]; startMinute: number; endMinute: number }
export interface MonthlyPlan { description: string; objectives: string; topics: string; outcomes: string; startsOn: string | null; endsOn: string | null; updating: boolean }
export interface SubjectDetail { id: string; name: string; grade: string | null; startDate: string | null; sessions: ClassTime[]; nextClass: NextClass | null; plan: MonthlyPlan | null }
export interface StudentProfile extends StudentRow { language: string | null; school: string | null; mentorName: string | null; reviewDate: string | null; subjectDetails: SubjectDetail[] }

export const STUDENTS_HREF = '/tutor-portal/students';
export const STATUS: Record<StudentStatus, { label: string; tone: ChipTone }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  STARTING: { label: 'Starting soon', tone: 'info' },
  PAUSED: { label: 'Paused', tone: 'warning' },
  STOPPED: { label: 'Stopped', tone: 'neutral' },
};

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
export const levelOf = (s: Pick<StudentRow, 'grade' | 'curriculum'>) => [s.grade, s.curriculum].filter(Boolean).join(', ');

export const nextClassText = (c: NextClass | null, today: string) => (c ? `${c.date === today ? 'Today' : dayLabel(c.date)}, ${formatRange(c.startMinute, c.endMinute)}` : 'None in the next 2 weeks');

/** "Every Monday", "Week 1, Monday" or "First and third Monday". */
export function classDayText(t: ClassTime): string {
  const day = DAYS[t.dayOfWeek];
  if (t.frequency === 'BIWEEKLY' && t.week) return `Week ${t.week}, ${day}`;
  if (t.frequency === 'MONTHLY' && t.occurrences.length && !t.occurrences.includes('EVERY')) {
    const text = t.occurrences.map((o) => o.toLowerCase()).join(' and ');
    return `${text[0].toUpperCase()}${text.slice(1)} ${day}`;
  }
  return `Every ${day}`;
}

/** The lines a Mentor typed, without their own bullets or numbers. */
export const linesOf = (text: string) => text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);

export function planDates({ startsOn, endsOn }: Pick<MonthlyPlan, 'startsOn' | 'endsOn'>): string {
  if (startsOn && endsOn) return `${formatDate(startsOn)} to ${formatDate(endsOn)}`;
  if (startsOn) return `From ${formatDate(startsOn)}, end date not set`;
  return endsOn ? `Until ${formatDate(endsOn)}` : 'Dates not set';
}

/** How far through the plan's dates today is, or null when a date is missing. This is time passed, not work done. */
export function planTime(plan: Pick<MonthlyPlan, 'startsOn' | 'endsOn'>, today: string): { percent: number; text: string } | null {
  if (!plan.startsOn || !plan.endsOn || plan.endsOn < plan.startsOn) return null;
  const gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
  const total = gap(plan.startsOn, plan.endsOn) + 1;
  if (today < plan.startsOn) {
    const days = gap(today, plan.startsOn);
    return { percent: 0, text: `Starts in ${days} ${days === 1 ? 'day' : 'days'}` };
  }
  if (today > plan.endsOn) return { percent: 100, text: 'Ended' };
  const day = gap(plan.startsOn, today) + 1;
  return { percent: Math.round((day / total) * 100), text: `Day ${day} of ${total}` };
}

export function findStudents(rows: readonly StudentRow[], search: string, subjectId: string): StudentRow[] {
  const q = search.trim().toLowerCase();
  return rows.filter((s) => (!subjectId || s.subjects.some((x) => x.id === subjectId)) && (!q || s.name.toLowerCase().includes(q)));
}

/** Every subject across the students, once each. */
export const subjectsOf = (rows: readonly StudentRow[]) => [...new Map(rows.flatMap((s) => s.subjects).map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name));
