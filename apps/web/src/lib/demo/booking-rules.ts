/**
 * A family can have several children and subjects, each with its own demo, so a lead can be booked
 * again while it is in the demo stage, not only before its first demo (owner decision 2026-12-10).
 * The API enforces the same rule; this keeps the buttons and messages in step with it.
 */
export const DEMO_BOOKABLE_LEAD_STATUSES = ['INTERESTED', 'DEMO_BOOKED', 'DEMO_COMPLETED'] as const;

type FamilyLead = { status?: string | null; students?: Array<{ enrollmentState?: string | null }> | null } | null | undefined;
const inDemoStage = (lead: FamilyLead) => (DEMO_BOOKABLE_LEAD_STATUSES as readonly string[]).includes(lead?.status ?? '');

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

/** The children who can get a demo now: everyone in the demo stage, later only a child who is not enrolled yet. */
export function childrenForDemo<T extends { enrollmentState?: string | null }>(lead: { status?: string | null; students?: T[] | null } | null | undefined): T[] {
  const students = lead?.students ?? [];
  return inDemoStage(lead) ? students : students.filter((s) => isNewChildOfEnrolledFamily(lead, s));
}

export function canBookDemoForLead(lead: FamilyLead): boolean {
  return inDemoStage(lead) || childrenForDemo(lead).length > 0;
}

export const DEMO_BOOKABLE_LEAD_STATUS_TEXT = 'Interested, Demo booked or Demo completed';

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
 * The first demo whose start has already passed, as a 0-based index, or -1. The API refuses a past start for anyone without
 * demo.manage_team (a Demo Head may record a demo after the fact), so the dialog says so before sending. A demo booked for
 * today with the default 10:00 start, opened in the afternoon, is the usual case.
 */
export function firstPastStart(starts: Array<Date | null>, now: Date = new Date()): number {
  return starts.findIndex((s) => s !== null && !Number.isNaN(s.getTime()) && s.getTime() < now.getTime());
}
