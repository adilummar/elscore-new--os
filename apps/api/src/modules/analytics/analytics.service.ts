import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../common/prisma/prisma.service';
import { BUSINESS_TIMEZONE } from '../../common/time/business-time';

import { SalesOverviewService } from './sales-overview.service';

type Period = { from?: string; to?: string };

export const share = (part: number, whole: number): string => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '0%');

/** A payment date is a calendar day. The UAE days that a period covers; to is not included in it. */
export function paymentDays(query: Period) {
  const day = (at: Date) => new Date(new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at));
  return {
    ...(query.from && { gte: day(new Date(query.from)) }),
    ...(query.to && { lte: day(new Date(new Date(query.to).getTime() - 1)) }),
  };
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sales: SalesOverviewService,
  ) {}

  private getDates(query: { from?: string; to?: string }) {
    const fromDate = query.from ? new Date(query.from) : undefined;
    const toDate = query.to ? new Date(query.to) : undefined;
    return { fromDate, toDate };
  }

  async getOverview(query: Period) {
    const [sales, money, activeEmployees] = await Promise.all([
      this.sales.getPeriod(query),
      this.getCollections(query),
      this.prisma.employee.count({ where: { employmentStatus: 'ACTIVE' } }),
    ]);
    return {
      openLeads: sales.pipeline.reduce((sum, p) => sum + p.count, 0),
      newLeads: sales.figures.leads,
      enrolled: sales.figures.enrolled,
      collected: sales.figures.collected,
      collectedWithFees: money.aed,
      collectedInr: money.inr,
      conversionRate: share(sales.funnel.enrolled, sales.funnel.leads),
      activeEmployees,
    };
  }

  /** All verified payments by the day they were paid, registration fees included. Each currency on its own. */
  private async getCollections(query: Period) {
    const rows = await this.prisma.collection.groupBy({
      by: ['currency'],
      _sum: { amount: true },
      where: { status: 'POSTED', collectedAt: paymentDays(query) },
    });
    const of = (currency: 'AED' | 'INR') => Number(rows.find((r) => r.currency === currency)?._sum.amount ?? 0);
    return { aed: of('AED'), inr: of('INR') };
  }

  async getMarketing(query: { from?: string; to?: string }) {
    const { fromDate, toDate } = this.getDates(query);
    const dateFilter = fromDate || toDate ? {
      ...(fromDate && { gte: fromDate }),
      ...(toDate && { lte: toDate }),
    } : undefined;

    // Period Marketing Leads
    const periodWhere = {
      isArchived: false,
      marketingAttribution: { isNot: null },
      ...(dateFilter && { createdAt: dateFilter })
    };

    const [totalMarketing, newMarketing, enrolled, paid] = await Promise.all([
      this.prisma.lead.count({ where: { isArchived: false, marketingAttribution: { isNot: null } } }),
      this.prisma.lead.count({ where: periodWhere }),
      this.prisma.lead.count({ where: { ...periodWhere, status: 'ENROLLED' } }),
      this.prisma.lead.count({ where: { ...periodWhere, status: 'PAID' } })
    ]);

    // Group by source (channel)
    const sourceStats = await this.prisma.marketingAttribution.groupBy({
      by: ['channel'],
      _count: { leadId: true },
      where: {
        lead: { isArchived: false, ...(dateFilter && { createdAt: dateFilter }) }
      }
    });

    // Detailed hierarchy from MarketingInteraction
    const interactions = await this.prisma.marketingInteraction.groupBy({
      by: ['provider', 'campaignName', 'adsetName', 'adName'],
      _count: { leadId: true },
      where: {
        isOriginal: true,
        lead: { isArchived: false, ...(dateFilter && { createdAt: dateFilter }) }
      }
    });

    return {
      totalMarketing,
      newMarketing,
      enrolled,
      paid,
      conversionRate: newMarketing > 0 ? ((enrolled / newMarketing) * 100).toFixed(1) + '%' : '0%',
      sources: sourceStats.map(s => ({
        channel: s.channel || 'UNKNOWN',
        leads: s._count.leadId
      })),
      hierarchy: interactions
    };
  }

  async getSales(query: Period) {
    const sales = await this.sales.getPeriod(query);
    const names = new Map(sales.team.map((t) => [t.id, t.name]));
    return {
      performance: sales.rows.map((r) => ({
        id: r.id,
        name: r.name,
        openLeads: r.openLeads,
        newLeads: r.leads,
        contacted: r.contacted,
        enrolled: r.enrolled,
        overdueFollowups: r.overdue,
        conversionRate: share(r.leadsWon, r.leads),
      })),
      overdue: sales.attention.overdueFollowUps.leads.map((l) => ({
        ...l,
        ownerName: l.ownerId ? names.get(l.ownerId) ?? 'Not in Sales' : 'No owner',
      })),
    };
  }

  async getPipeline(query: { from?: string; to?: string }) {
    // Current state, ignores period mostly, unless we filter by leads created in period
    const { fromDate, toDate } = this.getDates(query);
    const dateFilter = fromDate || toDate ? {
      ...(fromDate && { gte: fromDate }),
      ...(toDate && { lte: toDate }),
    } : undefined;

    const stats = await this.prisma.lead.groupBy({
      by: ['status'],
      _count: { id: true },
      where: {
        isArchived: false,
        ...(dateFilter && { createdAt: dateFilter })
      }
    });

    return stats.map(s => ({
      status: s.status,
      count: s._count.id
    }));
  }

  async getDemos(query: Period) {
    const { figures: f } = await this.sales.getPeriod(query);
    const total = f.demosWaiting + f.demosDone + f.demosCancelled + f.demosMissed;
    return { scheduled: f.demosWaiting, completed: f.demosDone, cancelled: f.demosCancelled, noShow: f.demosMissed, total, completionRate: share(f.demosDone, total) };
  }

  async getFinance(query: Period) {
    const [money, outstanding] = await Promise.all([
      this.getCollections(query),
      this.prisma.invoice.aggregate({
        _sum: { outstanding: true },
        // Outstanding is current state: what customers still owe on live bills.
        where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, currency: 'AED' },
      }),
    ]);
    return { periodCollections: money.aed, periodCollectionsInr: money.inr, outstanding: Number(outstanding._sum.outstanding ?? 0) };
  }

  async getHr() {
    // HR is purely current state in V1
    const [total, active, inactive] = await Promise.all([
      this.prisma.employee.count(),
      this.prisma.employee.count({ where: { employmentStatus: 'ACTIVE' } }),
      this.prisma.employee.count({ where: { employmentStatus: { not: 'ACTIVE' } } })
    ]);

    const deptStats = await this.prisma.employee.groupBy({
      by: ['departmentId'],
      _count: { id: true },
      where: { employmentStatus: 'ACTIVE' }
    });

    const departments = await this.prisma.department.findMany();
    const headcountByDept = deptStats.map(d => {
      const dept = departments.find(dep => dep.id === d.departmentId);
      return {
        department: dept?.name || 'Unknown',
        count: d._count.id
      };
    });

    return { total, active, inactive, headcountByDept };
  }

  async getAttention() {
    const [sales, overdueInstallments] = await Promise.all([
      this.sales.getPeriod({}),
      this.prisma.installment.count({ where: { status: 'PENDING', dueDate: { lt: new Date() } } }),
    ]);
    return { overdueFollowUps: sales.attention.overdueFollowUps.count, overdueInstallments };
  }
}
