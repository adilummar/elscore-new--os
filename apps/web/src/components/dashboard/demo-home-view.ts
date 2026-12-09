/** The Demos queues a home tile can open; they match the tabs of the Demos page. */
export const DEMO_VIEWS = ['all', 'ready_for_sales', 'my_queue', 'unassigned', 'overdue', 'today', 'upcoming', 'completed', 'pending'] as const;
export type DemoView = (typeof DEMO_VIEWS)[number];

/** A ?view= value from a link, or 'all' for anything unknown. */
export const demoViewOf = (v: string | null | undefined): DemoView => (DEMO_VIEWS as readonly string[]).includes(v ?? '') ? (v as DemoView) : 'all';

export interface TodayDemo {
  id: string;
  time: string;
  student: string;
  subject: string;
  tutor: string | null;
  status: string;
  stage: string;
}

const nameOf = (p: any): string | null => {
  if (!p) return null;
  const first = p.employee?.firstName ?? p.firstName;
  if (first) return `${first} ${p.employee?.lastName ?? p.lastName ?? ''}`.trim();
  return p.email ?? null;
};

/** The fields the home shows for one demo, read the same way as the Demos list reads them. */
export function toTodayDemo(d: any): TodayDemo {
  const session = d.booking?.sessions?.[0];
  const at = new Date(d.scheduledAt);
  return {
    id: d.id,
    time: Number.isNaN(at.getTime()) ? '' : at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    student: d.student ? `${d.student.firstName ?? ''} ${d.student.lastName ?? ''}`.trim() || 'Unknown student' : 'Unknown student',
    subject: [d.subject?.name ?? session?.subject?.name, d.grade?.name ?? session?.grade?.name].filter(Boolean).join(', ') || 'Subject',
    tutor: nameOf(d.tutor ?? session?.tutorAssignments?.[0]?.tutor),
    status: String(d.status ?? ''),
    stage: String(d.operationalStage ?? ''),
  };
}

export const STAGE_LABEL: Record<string, string> = {
  VALID_DEMO: 'Valid demo', PREPARATION: 'Preparation', TUTOR_ASSIGNED: 'Tutor assigned', LINK_SHARED: 'Link shared', PARENT_CONFIRMATION: 'Parent confirmed',
  COMPLETED: 'Completed', NOT_SHOW: 'No-show', CANCELLED: 'Cancelled', RESCHEDULED: 'Rescheduled',
};
