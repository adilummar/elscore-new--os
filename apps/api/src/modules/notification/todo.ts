import { PrismaService } from '../../common/prisma/prisma.service';
import { businessToday } from '../finance/business-day';
import { LAST_CONTACT, nextStep, restToCollect } from '../finance/income/pending-payment';

export interface AlertRow {
  id: string;
  type: string;
  entityId: string | null;
  message: string;
  createdAt: Date;
}

/**
 * What each "to do" alert asks for. An alert leaves the To do list when the work is done in the software, whoever did it,
 * not when it is read. Two alerts of the same group about the same record are one piece of work: the newest is shown.
 */
const GROUP_OF: Record<string, Group> = {
  LEAD_NEW: 'contactLead',
  LEAD_NOT_CONTACTED: 'contactLead',
  LEAD_NO_OWNER: 'leadOwner',
  FOLLOWUP_REMINDER: 'followUp',
  FOLLOWUP_OVERDUE: 'followUp',
  DEMO_BOOKED: 'demoTutor',
  DEMO_NOT_READY: 'demoReady',
  DEMO_COMPLETED: 'quotation',
  QUOTATION_LATE: 'quotation',
  QUOTATION_TO_VERIFY: 'verifyQuotation',
  QUOTATION_REJECTED: 'fixQuotation',
  DEMO_NO_SHOW: 'newDemoTime',
  PAYMENT_TO_VERIFY: 'verifyPayment',
  PAYMENT_CHECK_LATE: 'verifyPayment',
  PAYMENT_RETURNED: 'fixPayment',
  PAYMENT_FIX_LATE: 'fixPayment',
  PAYMENT_REST_DUE: 'collectRest',
  MENTORING_AWAITING_ALLOCATION: 'chooseMentor',
  MENTORING_ALLOCATED: 'startStudent',
  MENTOR_NOT_STARTED: 'startStudent',
  MENTORING_APPROVAL_PENDING: 'approveStudent',
  MENTORING_REMINDER: 'classUpdate',
  LEAVE_REQUESTED: 'leave',
};

type Group = keyof typeof STILL_OPEN;
export const TODO_TYPES = Object.keys(GROUP_OF);

const CLOSED_LEAD = ['ENROLLED', 'PAID', 'NOT_INTERESTED', 'NO_RESPONSE', 'LOST', 'JUNK'] as const;
const OPEN_DEMO = ['SCHEDULED', 'ASSIGNED'] as const;
type Find = (db: PrismaService, ids: string[], userId: string, now: Date) => Promise<string[]>;
const idsOf = (rows: { id: string }[]) => rows.map((r) => r.id);

/** For each group: which of these records still need the work. */
const STILL_OPEN = {
  contactLead: async (db, ids, userId) => idsOf(await db.lead.findMany({ where: { id: { in: ids }, status: 'NEW', isArchived: false, assignedToUserId: userId }, select: { id: true } })),
  leadOwner: async (db, ids) => idsOf(await db.lead.findMany({ where: { id: { in: ids }, assignedToUserId: null, isArchived: false, status: { notIn: [...CLOSED_LEAD] } }, select: { id: true } })),
  followUp: async (db, ids, userId) => idsOf(await db.followUp.findMany({ where: { id: { in: ids }, status: { in: ['SCHEDULED', 'OVERDUE'] }, lead: { assignedToUserId: userId, isArchived: false } }, select: { id: true } })),
  demoTutor: async (db, ids) => idsOf(await db.demo.findMany({ where: { id: { in: ids }, status: 'SCHEDULED', tutorId: null }, select: { id: true } })),
  demoReady: async (db, ids, _userId, now) => {
    const rows = await db.demoBooking.findMany({ where: { OR: [{ id: { in: ids } }, { legacyDemoId: { in: ids } }], scheduledDate: { gt: now }, status: { in: [...OPEN_DEMO] } }, select: { id: true, legacyDemoId: true, linkSharedAt: true } });
    const demos = await db.demo.findMany({ where: { id: { in: ids }, status: { in: [...OPEN_DEMO] } }, select: { id: true, tutorId: true } });
    return idsOf(demos.filter((d) => rows.some((r) => (r.legacyDemoId ?? r.id) === d.id && (!d.tutorId || !r.linkSharedAt))));
  },
  quotation: async (db, ids) => idsOf(await db.demo.findMany({ where: { id: { in: ids }, status: 'COMPLETED', student: { Quotation: { none: {} }, enrollmentHandover: null, lead: { isArchived: false, status: { notIn: [...CLOSED_LEAD] } } } }, select: { id: true } })),
  verifyQuotation: async (db, ids) => idsOf(await db.quotation.findMany({ where: { id: { in: ids }, headCheck: 'PENDING', sentToFinanceAt: null, lead: { isArchived: false } }, select: { id: true } })),
  // A new quotation for the child replaces the rejected one, so nothing is left to correct.
  fixQuotation: async (db, ids) => {
    const rows = await db.quotation.findMany({ where: { id: { in: ids }, headCheck: 'REJECTED', lead: { isArchived: false, status: { notIn: [...CLOSED_LEAD] } } }, select: { id: true, createdAt: true, student: { select: { Quotation: { select: { createdAt: true } } } } } });
    return idsOf(rows.filter((q) => !q.student.Quotation.some((other) => other.createdAt > q.createdAt)));
  },
  newDemoTime: async (db, ids) => idsOf(await db.demo.findMany({ where: { id: { in: ids }, status: 'NO_SHOW', student: { demos: { none: { status: { in: [...OPEN_DEMO] } } }, lead: { isArchived: false, status: { notIn: [...CLOSED_LEAD] } } } }, select: { id: true } })),
  verifyPayment: async (db, ids) => idsOf(await db.invoice.findMany({ where: { id: { in: ids }, paymentSubmissions: { some: { verification: 'PENDING_VERIFICATION' } } }, select: { id: true } })),
  fixPayment: async (db, ids) => idsOf(await db.invoice.findMany({ where: { id: { in: ids }, status: { not: 'VOIDED' }, paymentSubmissions: { some: { verification: 'RETURNED' } } }, select: { id: true } })),
  collectRest: async (db, ids, _userId, now) => {
    const today = businessToday(now);
    const rows = await db.invoice.findMany({ where: { id: { in: ids }, ...restToCollect(today) }, select: { id: true, dueDate: true, collectionFollowUps: LAST_CONTACT } });
    return idsOf(rows.filter((r) => (nextStep(r)?.date ?? today) <= today));
  },
  chooseMentor: async (db, ids) => idsOf(await db.mentoringActivation.findMany({ where: { id: { in: ids }, status: 'AWAITING_ALLOCATION' }, select: { id: true } })),
  startStudent: async (db, ids) => idsOf(await db.mentoringActivation.findMany({ where: { id: { in: ids }, status: 'ACTIVATION_IN_PROGRESS', currentStage: 1 }, select: { id: true } })),
  approveStudent: async (db, ids) => idsOf(await db.mentoringActivation.findMany({ where: { id: { in: ids }, status: 'PENDING_FINAL_APPROVAL' }, select: { id: true } })),
  classUpdate: async (db, ids) => idsOf(await db.mentoringClassSession.findMany({ where: { id: { in: ids }, status: { in: ['SCHEDULED', 'RESCHEDULED', 'RETURNED_FOR_CORRECTION'] }, tutorSubmittedAt: null }, select: { id: true } })),
  leave: async (db, ids) => idsOf(await db.employeeLeaveRequest.findMany({ where: { id: { in: ids }, status: 'PENDING' }, select: { id: true } })),
} satisfies Record<string, Find>;

/** Class reminders share one type; only a missing class update is work to do. */
const MISSING_UPDATE = /^(Class update pending|The tutor update is still missing)/;

export function groupOf(row: Pick<AlertRow, 'type' | 'message' | 'entityId'>): Group | null {
  if (!row.entityId) return null;
  if (row.type === 'MENTORING_REMINDER' && !MISSING_UPDATE.test(row.message)) return null;
  return GROUP_OF[row.type] ?? null;
}

/** The ids of the alerts whose work is still open, newest per piece of work. `rows` must be newest first. */
export async function openTodoIds(db: PrismaService, rows: AlertRow[], userId: string, now: Date = new Date()): Promise<Set<string>> {
  const newest = new Map<string, AlertRow>();
  const byGroup = new Map<Group, Set<string>>();
  for (const r of rows) {
    const group = groupOf(r);
    if (!group || !r.entityId) continue;
    const work = `${group}:${r.entityId}`;
    if (!newest.has(work)) newest.set(work, r);
    byGroup.set(group, (byGroup.get(group) ?? new Set()).add(r.entityId));
  }
  const open = new Set<string>();
  await Promise.all(
    [...byGroup].map(async ([group, ids]) => {
      for (const id of await (STILL_OPEN[group] as Find)(db, [...ids], userId, now)) {
        const row = newest.get(`${group}:${id}`);
        if (row) open.add(row.id);
      }
    }),
  );
  return open;
}

/** Alerts made before they carried a link. */
export function fallbackAction(row: Pick<AlertRow, 'type' | 'message'> & { entityType: string | null }): string | null {
  if (row.type === 'MENTORING_REMINDER') {
    if (row.message.startsWith('The tutor update is still missing')) return '/mentoring/classes';
    return row.entityType === 'Exam' ? '/tutor-portal/exams' : '/tutor-portal';
  }
  return row.type.startsWith('FOLLOWUP_') ? '/follow-ups' : null;
}
