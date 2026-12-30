import { staffName } from './demo-list-filter';

export interface SubjectDemo {
  at: string;
  /** Null when nobody has the demo yet. */
  coordinator: string | null;
  /** Completed or missed: an older demo without a coordinator will not get one any more. */
  over: boolean;
}

/** The student's latest demo in a subject that is not cancelled, with its coordinator. Null when none is booked. */
export function subjectDemo(student: any, subjectId: string): SubjectDemo | null {
  const found = (student?.demoBookings ?? [])
    .filter((b: any) => b.status !== 'CANCELLED')
    .flatMap((b: any) => (b.sessions ?? [])
      .filter((s: any) => s.status !== 'CANCELLED' && (s.subjectId ?? s.subject?.id) === subjectId)
      .map((s: any) => ({ at: s.scheduledStart ?? b.scheduledDate, coordinator: staffName(b.coordinator) || null, over: ['COMPLETED', 'NO_SHOW'].includes(b.status) })))
    .sort((a: SubjectDemo, b: SubjectDemo) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return found[0] ?? null;
}
