import { Injectable } from '@nestjs/common';
import { Currency, DemoBookingStatus, FollowUpStatus, LeadStatus, Prisma } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { businessDateKey, INDIA_TIMEZONE, indiaDayRange } from '../../common/time/business-time';

import { LIST_LIMIT, periodFigures } from './sales-overview';

const DAY_MS = 86_400_000;

type Owned = { ownerId: string | null };
const fullName = (p: { firstName: string | null; lastName: string | null } | null) => [p?.firstName, p?.lastName].filter(Boolean).join(' ').trim();

/** Today for the Sales Head, by the day in India. It counts like the Sales report, for one day in place of a month. */
@Injectable()
export class SalesTodayService {
  constructor(private readonly prisma: PrismaService) {}

  async getToday(now = new Date()) {
    const date = businessDateKey(now, INDIA_TIMEZONE);
    const from = indiaDayRange(date).start;
    const today = { from, to: new Date(from.getTime() + DAY_MS) };
    const yesterday = { from: new Date(from.getTime() - DAY_MS), to: from };
    const window = { gte: yesterday.from, lt: today.to };
    const live = { isArchived: false } satisfies Prisma.LeadWhereInput;
    const active = { in: [FollowUpStatus.SCHEDULED, FollowUpStatus.OVERDUE] };
    const owner = { select: { assignedToUserId: true } };

    const [team, leads, demos, quotations, enrolments, money, done, left, overdue, quotationsToVerify] = await Promise.all([
      this.prisma.user.findMany({
        where: { status: 'ACTIVE', userRoles: { some: { role: { code: { in: ['SALES_HEAD', 'SALES_COUNSELLOR'] } } } } },
        select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
      }),
      this.prisma.lead.findMany({ where: { ...live, createdAt: window }, select: { id: true, createdAt: true, assignedToUserId: true } }),
      this.prisma.demoBooking.findMany({
        where: { scheduledDate: window, lead: live },
        orderBy: { scheduledDate: 'asc' },
        select: {
          id: true, legacyDemoId: true, status: true, scheduledDate: true, lead: owner,
          student: { select: { firstName: true, lastName: true } },
          sessions: { select: { subject: { select: { name: true } } } },
        },
      }),
      this.prisma.quotation.findMany({ where: { createdAt: window, lead: live }, select: { leadId: true, createdAt: true, lead: owner } }),
      this.prisma.leadStatusHistory.findMany({
        where: { newStatus: LeadStatus.ENROLLED, changedAt: window, lead: live },
        select: { leadId: true, changedAt: true, lead: owner },
      }),
      this.prisma.targetCreditLedger.findMany({ where: { timestamp: window }, select: { salesOwnerId: true, amount: true, currency: true, timestamp: true } }),
      this.prisma.followUp.findMany({ where: { lead: live, status: FollowUpStatus.COMPLETED, completedAt: window }, select: { completedAt: true, lead: owner } }),
      this.prisma.followUp.findMany({
        where: { lead: live, status: active, scheduledAt: { gte: today.from, lt: today.to } },
        orderBy: { scheduledAt: 'asc' },
        select: { id: true, scheduledAt: true, lead: { select: { id: true, businessId: true, firstName: true, lastName: true, assignedToUserId: true } } },
      }),
      this.prisma.followUp.count({ where: { lead: live, status: active, scheduledAt: { lt: today.from } } }),
      this.prisma.quotation.count({ where: { headCheck: 'PENDING', sentToFinanceAt: null, lead: live } }),
    ]);

    // AED and INR are counted apart and never added.
    const credited = (currency: Currency) => money.filter((m) => m.currency === currency).map((m) => ({ amount: Number(m.amount), at: m.timestamp, ownerId: m.salesOwnerId }));
    const facts = {
      leads: leads.map((l) => ({ id: l.id, at: l.createdAt, ownerId: l.assignedToUserId })),
      demos: demos.map((d) => ({ status: d.status, at: d.scheduledDate, ownerId: d.lead.assignedToUserId })),
      quotations: quotations.map((q) => ({ leadId: q.leadId, at: q.createdAt, ownerId: q.lead.assignedToUserId })),
      enrolments: enrolments.map((e) => ({ leadId: e.leadId, at: e.changedAt, ownerId: e.lead.assignedToUserId })),
      money: credited(Currency.AED),
      rupees: credited(Currency.INR),
    };
    const demosToday = demos.filter((d) => d.scheduledDate >= today.from);
    const figures = (period: typeof today, owns: (r: Owned) => boolean) => ({
      ...periodFigures(facts, period, owns),
      followUpsDone: done.filter((f) => f.completedAt && f.completedAt >= period.from && f.completedAt < period.to && owns({ ownerId: f.lead.assignedToUserId })).length,
    });

    const people = team.map((t) => ({ id: t.id, name: fullName(t.employee) || t.email })).sort((a, b) => a.name.localeCompare(b.name));
    const ids = new Set(people.map((p) => p.id));
    const row = (id: string | null, name: string, owns: (r: Owned) => boolean) => ({
      id, name, ...figures(today, owns),
      demosToday: demosToday.filter((d) => d.status !== DemoBookingStatus.CANCELLED && owns({ ownerId: d.lead.assignedToUserId })).length,
      followUpsLeft: left.filter((f) => owns({ ownerId: f.lead.assignedToUserId })).length,
    });
    const rows = people.map((p) => row(p.id, p.name, (r) => r.ownerId === p.id));
    // Work owned by nobody, or by someone outside Sales, is in the totals, so the table shows it too.
    const { id: _id, name: _name, ...others } = row(null, '', (r) => !r.ownerId || !ids.has(r.ownerId));
    if (Object.values(others).some((n) => n !== 0)) rows.push({ id: null, name: 'Others or no owner', ...others });

    const nameOf = new Map(people.map((p) => [p.id, p.name]));
    const ownerName = (id: string | null) => (id ? nameOf.get(id) ?? 'Not in Sales' : 'No owner');
    const everyone = () => true;
    return {
      date,
      figures: figures(today, everyone),
      yesterday: figures(yesterday, everyone),
      overdueBefore: overdue,
      quotationsToVerify,
      demos: {
        count: demosToday.length,
        list: demosToday.slice(0, LIST_LIMIT).map((d) => ({
          id: d.legacyDemoId ?? d.id, at: d.scheduledDate, status: d.status, student: fullName(d.student) || 'Student', owner: ownerName(d.lead.assignedToUserId),
          subject: [...new Set(d.sessions.map((s) => s.subject?.name).filter(Boolean))].join(', '),
        })),
      },
      followUps: {
        count: left.length,
        list: left.slice(0, LIST_LIMIT).map((f) => ({ id: f.id, leadId: f.lead.id, at: f.scheduledAt, name: fullName(f.lead) || f.lead.businessId, owner: ownerName(f.lead.assignedToUserId) })),
      },
      rows,
    };
  }
}
