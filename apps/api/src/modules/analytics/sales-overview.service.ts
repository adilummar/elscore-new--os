import { BadRequestException, Injectable } from '@nestjs/common';
import { CollectionStatus, Currency, FollowUpStatus, LeadStatus, Prisma, SalesTargetType, VerificationStatus } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { businessMonthRange, businessMonthNow } from '../../common/time/business-time';
import { SalesTargetService } from '../sales-target/sales-target.service';

import { AttentionLead, buildSalesOverview, CLOSED_STATUSES, MonthWindow, OPEN_STATUSES, SalesOverview } from './sales-overview';

const DAY_MS = 86_400_000;
const TREND_MONTHS = 6;

const LEAD_LINE = { id: true, firstName: true, lastName: true, businessId: true, assignedToUserId: true } satisfies Prisma.LeadSelect;
type LeadLine = Prisma.LeadGetPayload<{ select: typeof LEAD_LINE }>;

const line = (lead: LeadLine, since: Date): AttentionLead => ({
  leadId: lead.id,
  name: [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim() || lead.businessId,
  ownerId: lead.assignedToUserId,
  since,
});

/** Newest row per lead, from rows sorted newest first. */
function latestPerLead<T extends { leadId: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.leadId) && seen.add(r.leadId));
}

@Injectable()
export class SalesOverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salesTargets: SalesTargetService,
  ) {}

  async getOverview(query: { month?: string; person?: string }, now = new Date()): Promise<SalesOverview> {
    if (query.month && !/^20\d{2}-(0[1-9]|1[0-2])$/.test(query.month)) throw new BadRequestException('Month must look like 2026-12.');
    const [year, month] = (query.month ?? businessMonthNow(now)).split('-').map(Number) as [number, number];
    const months: MonthWindow[] = Array.from({ length: TREND_MONTHS }, (_, i) => {
      const first = new Date(Date.UTC(year, month - TREND_MONTHS + i, 1));
      const [y, m] = [first.getUTCFullYear(), first.getUTCMonth() + 1];
      return { key: `${y}-${String(m).padStart(2, '0')}`, ...businessMonthRange(y, m) };
    });
    return this.load(months, query.person || null, now, { year, month });
  }

  /**
   * The same figures for any period, for the dashboards. ownerId limits them to one person's leads, whatever that
   * person's role is. from is included, to is not.
   */
  async getPeriod(query: { from?: string; to?: string }, ownerId: string | null = null, now = new Date()): Promise<SalesOverview> {
    const to = query.to ? new Date(query.to) : now;
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * DAY_MS);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) throw new BadRequestException('The period is not valid.');
    return this.load([{ key: 'period', from, to }], ownerId, now, null, ownerId !== null);
  }

  /** targetMonth is null when the period is not a calendar month: targets are set per month. */
  private async load(months: MonthWindow[], person: string | null, now: Date, targetMonth: { year: number; month: number } | null, onlyPerson = false) {
    const current = months[months.length - 1]!;
    const window = { gte: months[0]!.from, lt: current.to };
    const thisMonth = { gte: current.from, lt: current.to };
    const live = { isArchived: false } satisfies Prisma.LeadWhereInput;
    const active = { in: [FollowUpStatus.SCHEDULED, FollowUpStatus.OVERDUE] };
    const owner = { select: { assignedToUserId: true } };

    const [team, leads, cohort, demos, quotations, enrolments, money, rupees, targets, teamTarget, open, lost] = await Promise.all([
      this.prisma.user.findMany({
        where: { status: 'ACTIVE', userRoles: { some: { role: { code: { in: ['SALES_HEAD', 'SALES_COUNSELLOR'] } } } } },
        select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
      }),
      this.prisma.lead.findMany({ where: { ...live, createdAt: window }, select: { id: true, createdAt: true, assignedToUserId: true } }),
      this.prisma.lead.findMany({
        where: { ...live, createdAt: thisMonth },
        select: {
          source: true, status: true, assignedToUserId: true,
          demoBookings: { where: { status: 'COMPLETED' }, select: { id: true }, take: 1 },
          Quotation: { select: { id: true }, take: 1 },
        },
      }),
      this.prisma.demoBooking.findMany({ where: { scheduledDate: window, lead: live }, select: { status: true, scheduledDate: true, lead: owner } }),
      this.prisma.quotation.findMany({ where: { createdAt: window, lead: live }, select: { leadId: true, createdAt: true, lead: owner } }),
      this.prisma.leadStatusHistory.findMany({
        where: { newStatus: LeadStatus.ENROLLED, changedAt: window, lead: live },
        select: { leadId: true, changedAt: true, lead: owner },
      }),
      // The same money the targets count: verified payments, without registration fees, minus reversals and refunds.
      this.prisma.targetCreditLedger.findMany({ where: { timestamp: window }, select: { salesOwnerId: true, amount: true, timestamp: true } }),
      // Counted from the moment Finance verified them, like the money above.
      this.prisma.collection.findMany({
        where: { currency: Currency.INR, status: CollectionStatus.POSTED, createdAt: window },
        select: { amount: true, createdAt: true, student: { select: { lead: owner } } },
      }),
      targetMonth
        ? this.prisma.salesTarget.findMany({ where: { periodYear: targetMonth.year, periodMonth: targetMonth.month }, select: { userId: true, targetType: true, targetValue: true } })
        : [],
      targetMonth
        ? this.prisma.teamSalesTarget.findFirst({
            where: { periodYear: targetMonth.year, periodMonth: targetMonth.month, targetType: SalesTargetType.REVENUE_AED, department: { code: 'SALES' } },
            select: { targetValue: true },
          })
        : null,
      this.prisma.lead.groupBy({ by: ['assignedToUserId', 'status'], where: { ...live, status: { in: OPEN_STATUSES } }, _count: { id: true } }),
      this.prisma.leadStatusHistory.findMany({
        // Only leads that are still closed: one that was reopened is not lost.
        where: { newStatus: { in: CLOSED_STATUSES }, changedAt: thisMonth, lead: { ...live, status: { in: CLOSED_STATUSES } } },
        orderBy: { changedAt: 'desc' },
        select: { leadId: true, newStatus: true, reason: true, changedAt: true, lead: { select: LEAD_LINE } },
      }),
    ]);

    const [overdue, notContacted, noFollowUp, demoNotQuoted, returned, noOwner, progress] = await Promise.all([
      this.prisma.followUp.findMany({
        where: { lead: live, status: active, OR: [{ status: FollowUpStatus.OVERDUE }, { scheduledAt: { lt: now } }] },
        orderBy: { scheduledAt: 'desc' },
        select: { leadId: true, scheduledAt: true, lead: { select: LEAD_LINE } },
      }),
      this.prisma.lead.findMany({ where: { ...live, status: LeadStatus.NEW, createdAt: { lt: new Date(now.getTime() - DAY_MS) } }, select: { ...LEAD_LINE, createdAt: true } }),
      this.prisma.lead.findMany({
        where: { ...live, status: { in: OPEN_STATUSES.filter((s) => s !== LeadStatus.NEW) }, followUps: { none: { status: active } } },
        select: { ...LEAD_LINE, updatedAt: true },
      }),
      this.prisma.lead.findMany({ where: { ...live, status: LeadStatus.DEMO_COMPLETED, Quotation: { none: {} } }, select: { ...LEAD_LINE, updatedAt: true } }),
      this.prisma.paymentSubmission.findMany({
        where: { verification: VerificationStatus.RETURNED, invoice: { sourceDepartment: 'SALES', student: { lead: live } } },
        orderBy: { pendingSince: 'desc' },
        select: { verifiedAt: true, pendingSince: true, invoice: { select: { student: { select: { lead: { select: LEAD_LINE } } } } } },
      }),
      this.prisma.lead.findMany({ where: { ...live, status: { in: OPEN_STATUSES }, assignedToUserId: null }, select: { ...LEAD_LINE, createdAt: true } }),
      Promise.all(targets.map(async (t) => [t.userId, (await this.salesTargets.getProgress(t.userId, targetMonth!.month, targetMonth!.year)).progress] as const)),
    ]);
    const progressOf = new Map(progress);
    const people = team.map((t) => ({ id: t.id, name: t.employee ? `${t.employee.firstName} ${t.employee.lastName}`.trim() : t.email })).sort((a, b) => a.name.localeCompare(b.name));
    // Someone outside Sales who only sees their own leads must never fall back to the whole team.
    if (onlyPerson && person && !people.some((p) => p.id === person)) people.push({ id: person, name: '' });

    return buildSalesOverview(
      {
        months,
        team: people,
        leads: leads.map((l) => ({ id: l.id, at: l.createdAt, ownerId: l.assignedToUserId })),
        cohort: cohort.map((l) => ({ source: l.source, status: l.status, ownerId: l.assignedToUserId, demoDone: l.demoBookings.length > 0, quoted: l.Quotation.length > 0 })),
        demos: demos.map((d) => ({ status: d.status, at: d.scheduledDate, ownerId: d.lead.assignedToUserId })),
        quotations: quotations.map((q) => ({ leadId: q.leadId, at: q.createdAt, ownerId: q.lead.assignedToUserId })),
        enrolments: enrolments.map((e) => ({ leadId: e.leadId, at: e.changedAt, ownerId: e.lead.assignedToUserId })),
        money: money.map((m) => ({ amount: Number(m.amount), at: m.timestamp, ownerId: m.salesOwnerId })),
        rupees: rupees.map((r) => ({ amount: Number(r.amount), at: r.createdAt, ownerId: r.student.lead?.assignedToUserId ?? null })),
        targets: targets.map((t) => ({ ownerId: t.userId, type: t.targetType, value: Number(t.targetValue), progress: progressOf.get(t.userId) ?? null })),
        teamTarget: teamTarget ? Number(teamTarget.targetValue) : null,
        open: open.map((o) => ({ ownerId: o.assignedToUserId, status: o.status, count: o._count.id })),
        lost: latestPerLead(lost).map((l) => ({ ...line(l.lead, l.changedAt), status: l.newStatus, reason: l.reason })),
        attention: {
          overdueFollowUps: latestPerLead(overdue).map((f) => line(f.lead, f.scheduledAt)),
          notContacted: notContacted.map((l) => line(l, l.createdAt)),
          noFollowUp: noFollowUp.map((l) => line(l, l.updatedAt)),
          demoNotQuoted: demoNotQuoted.map((l) => line(l, l.updatedAt)),
          paymentReturned: latestPerLead(returned.map((r) => line(r.invoice.student.lead, r.verifiedAt ?? r.pendingSince))),
          noOwner: noOwner.map((l) => line(l, l.createdAt)),
        },
      },
      person,
    );
  }
}
