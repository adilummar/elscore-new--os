/**
 * A family can have several children and subjects, each with its own demo, so a lead can be booked
 * again at every open stage, Negotiation included (owner decisions 2026-12-10 and 2026-12-28).
 * The API enforces the same rule; this keeps the buttons and messages in step with it.
 */
export const DEMO_BOOKABLE_LEAD_STATUSES = [
  'NEW', 'CONTACTED', 'INTERESTED', 'DEMO_BOOKED', 'DEMO_COMPLETED', 'NEGOTIATION', 'NURTURE', 'NO_RESPONSE',
] as const;

type Handover = { createdAt?: string | null } | null;
type SubjectOnFile = { createdAt?: string | null; removedAt?: string | null };

type FamilyLead = { status?: string | null; students?: Array<{ enrollmentState?: string | null; enrollmentHandover?: Handover; requirements?: SubjectOnFile[] | null }> | null } | null | undefined;
const isOpenLead = (lead: FamilyLead) => (DEMO_BOOKABLE_LEAD_STATUSES as readonly string[]).includes(lead?.status ?? '');

/**
 * A child who is not enrolled yet, while a brother or sister already is (owner decision 2026-12-23). The lead stays
 * Enrolled for the first child, so this child's own steps are shown on the child.
 */
export function isNewChildOfEnrolledFamily(lead: FamilyLead, student: { enrollmentState?: string | null } | null | undefined): boolean {
  return (
    (lead?.status === 'ENROLLED' || lead?.status === 'PAID') &&
    student?.enrollmentState !== 'ENROLLED' &&
    (lead?.students ?? []).some((s) => s.enrollmentState === 'ENROLLED')
  );
}

/** The subjects added to a child after the enrolment. An enrolled child can get a demo for these only, and it is optional (owner decision 2026-12-28). */
export function subjectsAddedAfterEnrolment<R extends SubjectOnFile>(student: { enrollmentHandover?: Handover; requirements?: R[] | null } | null | undefined): R[] {
  const enrolledAt = Date.parse(student?.enrollmentHandover?.createdAt ?? '');
  if (Number.isNaN(enrolledAt)) return [];
  return (student?.requirements ?? []).filter((r) => !r.removedAt && Date.parse(r.createdAt ?? '') > enrolledAt);
}

/** The child is already enrolled, so a demo is only for a new subject and the class schedule stays with the Mentor. */
export function isEnrolledChild(lead: FamilyLead, student: { enrollmentHandover?: Handover } | null | undefined): boolean {
  return (lead?.status === 'ENROLLED' || lead?.status === 'PAID') && Boolean(student?.enrollmentHandover);
}

/**
 * The children who can get a demo now: everyone while the lead is open. Later, a child who is not enrolled yet, and an
 * enrolled child with a subject added since, who is returned with those subjects only.
 */
export function childrenForDemo<T extends { enrollmentState?: string | null; enrollmentHandover?: Handover; requirements?: SubjectOnFile[] | null }>(
  lead: { status?: string | null; students?: T[] | null } | null | undefined,
): T[] {
  const students = lead?.students ?? [];
  if (isOpenLead(lead)) return students;
  return students.flatMap((s) => {
    if (isNewChildOfEnrolledFamily(lead, s)) return [s];
    const added = isEnrolledChild(lead, s) ? subjectsAddedAfterEnrolment(s) : [];
    return added.length > 0 ? [{ ...s, requirements: added }] : [];
  });
}

export function canBookDemoForLead(lead: FamilyLead): boolean {
  return isOpenLead(lead) || childrenForDemo(lead).length > 0;
}

export const DEMO_BOOKABLE_LEAD_STATUS_TEXT = 'open. Reopen a Lost, Not Interested or Junk lead first; after enrolment only a child who is not enrolled yet, or a subject added since, can get one';

export type NewChildDemo = 'NEEDED' | 'BOOKED' | 'COMPLETED' | 'SKIPPED';

/** Where the demo of a new child in an enrolled family stands, or null for any other child. */
export function newChildDemo(
  lead: FamilyLead,
  student: { enrollmentState?: string | null; demoSkippedAt?: string | null; demos?: Array<{ status?: string | null }> | null },
): NewChildDemo | null {
  if (!isNewChildOfEnrolledFamily(lead, student)) return null;
  const has = (...statuses: string[]) => (student.demos ?? []).some((d) => statuses.includes(d.status ?? ''));
  if (has('COMPLETED')) return 'COMPLETED';
  if (student.demoSkippedAt) return 'SKIPPED';
  return has('SCHEDULED', 'ASSIGNED') ? 'BOOKED' : 'NEEDED';
}

/**
 * What already happened with each subject of a child, by subject id. OPEN: a demo is booked, and the API refuses a second
 * one. DONE: a demo was completed, so it is not offered again by itself but can still be chosen. A missed or cancelled
 * demo does not count, so that subject is offered again.
 */
export function demoStateBySubject(student: { demoBookings?: any[] | null; demos?: any[] | null } | null | undefined): Map<string, 'OPEN' | 'DONE'> {
  const found = new Map<string, 'OPEN' | 'DONE'>();
  const add = (subjectId: string | null | undefined, status: string) => {
    if (!subjectId) return;
    if (['SCHEDULED', 'ASSIGNED', 'IN_PROGRESS'].includes(status)) found.set(subjectId, 'OPEN');
    else if (status === 'COMPLETED' && !found.has(subjectId)) found.set(subjectId, 'DONE');
  };
  const bookings = student?.demoBookings ?? [];
  for (const b of bookings) for (const s of b.sessions ?? []) add(s.subjectId ?? s.subject?.id ?? s.requirement?.subjectId, b.status);
  // Old demos without a booking; the others were counted above.
  const linked = new Set(bookings.map((b) => b.legacyDemoId).filter(Boolean));
  for (const d of student?.demos ?? []) if (!linked.has(d.id)) add(d.subjectId ?? d.subject?.id ?? d.requirement?.subjectId, d.status);
  return found;
}

/**
 * The first demo whose start has already passed, as a 0-based index, or -1. The API refuses a past start for anyone without
 * demo.manage_team (a Demo Head may record a demo after the fact), so the dialog says so before sending. A demo booked for
 * today with the default 10:00 start, opened in the afternoon, is the usual case.
 */
export function firstPastStart(starts: Array<Date | null>, now: Date = new Date()): number {
  return starts.findIndex((s) => s !== null && !Number.isNaN(s.getTime()) && s.getTime() < now.getTime());
}
