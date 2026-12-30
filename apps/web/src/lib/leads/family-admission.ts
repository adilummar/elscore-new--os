import { newChildDemo, type NewChildDemo } from '@/lib/demo/booking-rules';

import { leadStatusLabel } from './lead-status';

interface Child {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  enrollmentState?: string | null;
}
type Family = { status?: string | null; students?: Child[] | null } | null | undefined;

const nameOf = (c: Child) => [c.firstName, c.lastName].map((n) => n?.trim()).filter(Boolean).join(' ') || 'Student';

/** What a child who has not joined yet is waiting for. */
const WAITING_FOR: Record<NewChildDemo, string> = {
  NEEDED: 'demo needed',
  BOOKED: 'demo booked',
  COMPLETED: 'demo completed, payment pending',
  SKIPPED: 'demo skipped, payment pending',
};

export interface FamilyAdmission {
  enrolled: number;
  total: number;
  children: Array<{ id: string; name: string; enrolled: boolean }>;
}

/**
 * Who in the family has joined, enrolled children first. The lead has one status for the whole family and says Enrolled
 * from the first child on, so with brothers and sisters it cannot tell who joined. Null when it does say enough: one child,
 * or nobody enrolled yet.
 */
export function familyAdmission(lead: Family): FamilyAdmission | null {
  const students = lead?.students ?? [];
  const children = students.map((s) => ({ id: s.id, name: nameOf(s), enrolled: s.enrollmentState === 'ENROLLED' }));
  const enrolled = children.filter((c) => c.enrolled).length;
  if (children.length < 2 || enrolled === 0) return null;
  return { enrolled, total: children.length, children: [...children.filter((c) => c.enrolled), ...children.filter((c) => !c.enrolled)] };
}

/** The lead's status, with how many children it is true for while some have not joined: "Enrolled 1 of 2". */
export function familyStatusLabel(lead: Family): string {
  const label = leadStatusLabel(lead?.status);
  const family = familyAdmission(lead);
  return family && family.enrolled < family.total && lead?.status === 'ENROLLED' ? `${label} ${family.enrolled} of ${family.total}` : label;
}

/** The next thing a child who has not joined needs, on the lead page where the demos are known. */
export function waitingFor(lead: Family, studentId: string): string | null {
  const student = lead?.students?.find((s) => s.id === studentId);
  const state = student ? newChildDemo(lead as any, student as any) : null;
  return state ? WAITING_FOR[state] : null;
}
