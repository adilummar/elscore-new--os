import { Injectable } from '@nestjs/common';
import { DemoBookingStatus, FollowUpStatus, LeadStatus, Prisma, VerificationStatus } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { businessDateKey, INDIA_TIMEZONE, indiaDayRange } from '../../common/time/business-time';

import { LAST_CONTACT, nextStep, restToCollect } from '../finance/income/pending-payment';

import { OPEN_STATUSES } from './sales-overview';

const DAY_MS = 86_400_000;
const WAITING_DEMOS: DemoBookingStatus[] = [DemoBookingStatus.SCHEDULED, DemoBookingStatus.ASSIGNED, DemoBookingStatus.IN_PROGRESS];
const DEMO_WORDS: Partial<Record<DemoBookingStatus, string>> = { SCHEDULED: 'No tutor yet', ASSIGNED: 'Tutor assigned', IN_PROGRESS: 'Running now' };

export type WorkKind = 'followUp' | 'demo' | 'lead' | 'quotation' | 'payment';
export interface WorkItem {
  id: string;
  kind: WorkKind;
  /** What to do, or for finished work what was done. */
  task: string;
  name: string;
  detail: string;
  /** The planned time, or since when it waits, or when it was finished. */
  at: Date;
  /** True when `at` is a time of the day to keep. */
  timed: boolean;
  state: 'today' | 'late' | 'done';
  ownerId: string | null;
  owner: string;
  href: string;
}

const fullName = (p: { firstName: string | null; lastName: string | null } | null) => [p?.firstName, p?.lastName].filter(Boolean).join(' ').trim();
const LEAD = { id: true, businessId: true, firstName: true, lastName: true, assignedToUserId: true } satisfies Prisma.LeadSelect;
const STUDENT = { select: { firstName: true, lastName: true } };
const SUBJECTS = { select: { subject: { select: { name: true } } } };
const subjects = (sessions: Array<{ subject: { name: string } | null }>) => [...new Set(sessions.map((s) => s.subject?.name).filter(Boolean))].join(', ');

/** All the Sales work of the day in India: what is planned, what waits from before, and what is finished. */
@Injectable()
export class SalesWorkService {
  constructor(private readonly prisma: PrismaService) {}

  /** With an owner: only the work on that person's own leads, and only what that person can do. */
  async getWork(ownerId?: string, now = new Date()) {
    const date = businessDateKey(now, INDIA_TIMEZONE);
    const from = indiaDayRange(date).start;
    const today = { gte: from, lt: new Date(from.getTime() + DAY_MS) };
    const live = { isArchived: false, ...(ownerId ? { assignedToUserId: ownerId } : {}) } satisfies Prisma.LeadWhereInput;
    const open = { ...live, status: { in: OPEN_STATUSES } } satisfies Prisma.LeadWhereInput;

    const [team, followUps, followUpsDone, demos, missed, waitingLeads, toQuote, toVerify, rejected, returned, quoted, moves, rest, contacted] = await Promise.all([
      this.prisma.user.findMany({
        where: { status: 'ACTIVE', userRoles: { some: { role: { code: { in: ['SALES_HEAD', 'SALES_COUNSELLOR'] } } } } },
        select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
      }),
      this.prisma.followUp.findMany({
        where: { lead: live, status: { in: [FollowUpStatus.SCHEDULED, FollowUpStatus.OVERDUE] }, scheduledAt: { lt: today.lt } },
        select: { id: true, scheduledAt: true, lead: { select: LEAD } },
      }),
      this.prisma.followUp.findMany({
        where: { lead: live, status: FollowUpStatus.COMPLETED, completedAt: today },
        select: { id: true, completedAt: true, lead: { select: LEAD } },
      }),
      this.prisma.demoBooking.findMany({
        where: { lead: live, scheduledDate: today, status: { in: [...WAITING_DEMOS, DemoBookingStatus.COMPLETED] } },
        select: { id: true, legacyDemoId: true, status: true, scheduledDate: true, student: STUDENT, sessions: SUBJECTS, lead: { select: LEAD } },
      }),
      this.prisma.demoBooking.findMany({
        where: { lead: open, scheduledDate: { lt: today.lt }, status: DemoBookingStatus.NO_SHOW },
        orderBy: { scheduledDate: 'desc' },
        select: {
          id: true, legacyDemoId: true, studentId: true, scheduledDate: true, sessions: SUBJECTS, lead: { select: LEAD },
          student: { select: { firstName: true, lastName: true, demoBookings: { where: { status: { in: [...WAITING_DEMOS, DemoBookingStatus.COMPLETED] } }, select: { scheduledDate: true } } } },
        },
      }),
      this.prisma.lead.findMany({
        where: { ...live, OR: [{ status: LeadStatus.NEW }, ...(ownerId ? [] : [{ assignedToUserId: null, status: { in: OPEN_STATUSES } }])] },
        select: { ...LEAD, createdAt: true },
      }),
      // The same rule as "Demo done, no quotation" in the Sales report.
      this.prisma.lead.findMany({
        where: { ...live, status: LeadStatus.DEMO_COMPLETED, Quotation: { none: {} } },
        select: { ...LEAD, updatedAt: true, demoBookings: { where: { status: DemoBookingStatus.COMPLETED }, orderBy: { scheduledDate: 'desc' }, take: 1, select: { scheduledDate: true } } },
      }),
      // Only the Sales Head verifies.
      ownerId ? [] : this.prisma.quotation.findMany({
        where: { headCheck: 'PENDING', sentToFinanceAt: null, lead: live },
        select: { id: true, quotationNumber: true, studentName: true, createdAt: true, lead: { select: LEAD } },
      }),
      this.prisma.quotation.findMany({
        where: { headCheck: 'REJECTED', lead: open },
        select: { id: true, quotationNumber: true, studentName: true, createdAt: true, headCheckAt: true, lead: { select: LEAD }, student: { select: { Quotation: { select: { createdAt: true } } } } },
      }),
      this.prisma.paymentSubmission.findMany({
        where: { verification: VerificationStatus.RETURNED, invoice: { status: { not: 'VOIDED' }, sourceDepartment: 'SALES', student: { lead: live } } },
        select: { id: true, currency: true, amountReceived: true, verifiedAt: true, pendingSince: true, invoice: { select: { student: { select: { firstName: true, lastName: true, lead: { select: LEAD } } } } } },
      }),
      this.prisma.quotation.findMany({
        where: { createdAt: today, lead: live },
        select: { id: true, quotationNumber: true, studentName: true, createdAt: true, lead: { select: LEAD } },
      }),
      this.prisma.leadStatusHistory.findMany({
        where: { changedAt: today, lead: live, OR: [{ oldStatus: LeadStatus.NEW, newStatus: { in: OPEN_STATUSES } }, { newStatus: LeadStatus.ENROLLED }] },
        select: { id: true, oldStatus: true, newStatus: true, changedAt: true, lead: { select: LEAD } },
      }),
      this.prisma.invoice.findMany({
        where: { ...restToCollect(new Date(`${date}T00:00:00Z`)), sourceDepartment: 'SALES', student: { lead: live } },
        select: { id: true, dueDate: true, currency: true, outstanding: true, collectionFollowUps: LAST_CONTACT, student: { select: { firstName: true, lastName: true, lead: { select: LEAD } } } },
      }),
      this.prisma.collectionFollowUp.findMany({
        where: { type: 'CONTACT', createdAt: today, invoice: { quotationId: { not: null }, sourceDepartment: 'SALES', student: { lead: live } } },
        select: { id: true, outcome: true, createdAt: true, invoice: { select: { student: { select: { firstName: true, lastName: true, lead: { select: LEAD } } } } } },
      }),
    ]);

    const nameOf = new Map(team.map((t) => [t.id, fullName(t.employee) || t.email]));
    const items: WorkItem[] = [];
    const add = (lead: Prisma.LeadGetPayload<{ select: typeof LEAD }>, item: Omit<WorkItem, 'name' | 'detail' | 'timed' | 'ownerId' | 'owner' | 'href'> & Partial<WorkItem>) => {
      const id = lead.assignedToUserId;
      items.push({ name: fullName(lead) || lead.businessId, detail: '', timed: false, ownerId: id, owner: id ? nameOf.get(id) ?? 'Not in Sales' : 'No owner', href: `/leads/${lead.id}`, ...item });
    };
    const waits = (since: Date) => (since < from ? 'late' : 'today');

    for (const f of followUps) add(f.lead, { id: `follow-up:${f.id}`, kind: 'followUp', task: 'Follow up', at: f.scheduledAt, timed: true, state: f.scheduledAt < now ? 'late' : 'today' });
    for (const f of followUpsDone) add(f.lead, { id: `follow-up:${f.id}`, kind: 'followUp', task: 'Followed up', at: f.completedAt!, timed: true, state: 'done' });

    for (const d of demos) {
      const done = d.status === DemoBookingStatus.COMPLETED;
      add(d.lead, {
        id: `demo:${d.id}`, kind: 'demo', task: done ? 'Demo done' : 'Demo', name: fullName(d.student) || fullName(d.lead) || d.lead.businessId,
        detail: [subjects(d.sessions), DEMO_WORDS[d.status]].filter(Boolean).join(', '), at: d.scheduledDate, timed: true, state: done ? 'done' : 'today', href: `/demos/${d.legacyDemoId ?? d.id}`,
      });
    }
    // Only the newest missed demo of a child, and only while no later demo is booked or done.
    const missedChildren = new Set<string>();
    for (const d of missed) {
      if (missedChildren.has(d.studentId)) continue;
      missedChildren.add(d.studentId);
      if (d.student.demoBookings.some((b) => b.scheduledDate > d.scheduledDate)) continue;
      add(d.lead, { id: `missed:${d.id}`, kind: 'demo', task: 'Missed demo, book a new time', name: fullName(d.student) || fullName(d.lead) || d.lead.businessId, detail: subjects(d.sessions), at: d.scheduledDate, state: waits(d.scheduledDate), href: `/demos/${d.legacyDemoId ?? d.id}` });
    }

    // A new lead with a follow-up in this list is one piece of work, not two.
    const followed = new Set(followUps.map((f) => f.lead.id));
    for (const l of waitingLeads) {
      if (!l.assignedToUserId) add(l, { id: `owner:${l.id}`, kind: 'lead', task: 'Choose a counsellor', at: l.createdAt, state: waits(l.createdAt) });
      else if (!followed.has(l.id)) add(l, { id: `contact:${l.id}`, kind: 'lead', task: 'First contact', at: l.createdAt, state: waits(l.createdAt) });
    }

    for (const l of toQuote) {
      const since = l.demoBookings[0]?.scheduledDate ?? l.updatedAt;
      add(l, { id: `quote:${l.id}`, kind: 'quotation', task: 'Make the quotation', at: since, state: waits(since) });
    }
    for (const q of toVerify) add(q.lead, { id: `verify:${q.id}`, kind: 'quotation', task: 'Verify the quotation', name: q.studentName, detail: q.quotationNumber, at: q.createdAt, state: waits(q.createdAt), href: '/sales/quotations' });
    for (const q of rejected) {
      // A newer quotation for the child replaces the rejected one.
      if (q.student.Quotation.some((other) => other.createdAt > q.createdAt)) continue;
      const since = q.headCheckAt ?? q.createdAt;
      add(q.lead, { id: `fix:${q.id}`, kind: 'quotation', task: 'Correct the rejected quotation', name: q.studentName, detail: q.quotationNumber, at: since, state: waits(since), href: `/leads/${q.lead.id}?tab=finance` });
    }
    for (const p of returned) {
      const since = p.verifiedAt ?? p.pendingSince;
      const lead = p.invoice.student.lead;
      add(lead, { id: `payment:${p.id}`, kind: 'payment', task: 'Correct the payment Finance sent back', name: fullName(p.invoice.student) || fullName(lead) || lead.businessId, detail: `${p.currency} ${Number(p.amountReceived).toLocaleString('en-US')}`, at: since, state: waits(since), href: `/leads/${lead.id}?tab=finance` });
    }

    for (const b of rest) {
      const next = nextStep(b);
      const on = next?.date.toISOString().slice(0, 10);
      if (!next || !on || on > date) continue;
      const lead = b.student.lead;
      add(lead, { id: `rest:${b.id}`, kind: 'payment', task: next.step === 'CALL' ? 'Call about the pending payment' : 'Collect the pending payment', name: fullName(b.student) || fullName(lead) || lead.businessId, detail: `${b.currency} ${Number(b.outstanding).toLocaleString('en-US')}`, at: next.date, state: on < date ? 'late' : 'today', href: `/leads/${lead.id}?tab=finance` });
    }

    for (const c of contacted) {
      if (!c.invoice) continue;
      const lead = c.invoice.student.lead;
      add(lead, { id: `contacted:${c.id}`, kind: 'payment', task: c.outcome === 'NO_ANSWER' ? 'Called about the payment, no answer' : 'Next payment date set', name: fullName(c.invoice.student) || fullName(lead) || lead.businessId, at: c.createdAt, timed: true, state: 'done', href: `/leads/${lead.id}?tab=finance` });
    }
    for (const q of quoted) add(q.lead, { id: `quoted:${q.id}`, kind: 'quotation', task: 'Quotation made', name: q.studentName, detail: q.quotationNumber, at: q.createdAt, timed: true, state: 'done', href: `/leads/${q.lead.id}?tab=finance` });
    for (const m of moves) {
      const enrolled = m.newStatus === LeadStatus.ENROLLED;
      add(m.lead, { id: `move:${m.id}`, kind: 'lead', task: enrolled ? 'Enrolled' : 'First contact made', at: m.changedAt, timed: true, state: 'done' });
    }

    return { date, items: items.sort(byTurn) };
  }
}

/** Times to keep first, in the order of the day. Then the rest, the longest wait first. Finished work: the newest first. */
function byTurn(a: WorkItem, b: WorkItem): number {
  if (a.state === 'done' && b.state === 'done') return b.at.getTime() - a.at.getTime();
  return Number(b.timed) - Number(a.timed) || a.at.getTime() - b.at.getTime();
}
