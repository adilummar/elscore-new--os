import { Injectable } from '@nestjs/common';
import { LeadStatus } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { share } from '../analytics/analytics.service';
import { SalesOverviewService } from '../analytics/sales-overview.service';
import { workingMinutesBefore, workingMinutesBetween } from '../mentoring/mentoring-sla';

import { INITIAL_CONTACT_SLA_MINUTES } from './delayed-contact';
import { WorkingHoursService } from './working-hours.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workingHours: WorkingHoursService,
    private readonly sales: SalesOverviewService,
  ) {}

  /** The figures of the Sales report and the CEO dashboard for a period. Without readAll, for this person's leads only. */
  async getKpi(userId: string, readAll: boolean, period: { from?: string; to?: string } = {}) {
    const sales = await this.sales.getPeriod(period, readAll ? null : userId);
    return {
      openLeads: sales.pipeline.reduce((sum, p) => sum + p.count, 0),
      newLeads: sales.figures.leads,
      enrolled: sales.figures.enrolled,
      demosDone: sales.figures.demosDone,
      collected: sales.figures.collected,
      collectedInr: sales.figures.collectedInr,
      conversionRate: share(sales.funnel.enrolled, sales.funnel.leads),
      sources: sales.sources,
      team: readAll ? sales.rows.map((r) => ({ id: r.id, name: r.name, leads: r.leads, enrolled: r.enrolled })) : [],
    };
  }

  async getPipeline(userId: string, readAll: boolean) {
    const where = readAll ? { isArchived: false } : { assignedToUserId: userId, isArchived: false };
    
    const stats = await this.prisma.lead.groupBy({
      by: ['status'],
      where,
      _count: { id: true },
    });

    const pipeline = stats.map(s => ({
      status: s.status,
      count: s._count.id,
    }));

    return { pipeline };
  }

  /**
   * Leads past the initial 15-minute contact SLA. Only working time counts: a lead that arrives at night starts its
   * 15 minutes when work opens, and nothing gets later while the office is closed.
   *
   * LeadStatusHistory is written for every application status change:
   * creation inserts newStatus=NEW, updateStatus inserts the destination
   * status, and reopen inserts newStatus=NEW without deleting earlier rows.
   * A non-NEW history row therefore means the lead has been contacted at
   * least once, including NEW → CONTACTED → NEW.
   */
  async getDelayedLeads(userId: string, readAll: boolean, now = new Date()) {
    const working = await this.workingHours.policy();
    const where = this.delayedLeadWhere(userId, readAll, workingMinutesBefore(now, INITIAL_CONTACT_SLA_MINUTES, working));

    const [delayedCount, leads] = await Promise.all([
      this.prisma.lead.count({ where }),
      this.prisma.lead.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          createdAt: true,
          primaryPhone: true,
          whatsappNumber: true,
          assignedToUser: {
            select: {
              id: true,
              email: true,
              employee: { select: { firstName: true, lastName: true } },
            },
          },
        },
      }),
    ]);

    const delayedLeads = leads.map((lead) => ({
      ...lead,
      overdueMinutes: Math.max(0, workingMinutesBetween(lead.createdAt, now, working) - INITIAL_CONTACT_SLA_MINUTES),
    }));
    return { delayedCount, delayedLeads };
  }

  private delayedLeadWhere(userId: string, readAll: boolean, arrivedBy: Date) {
    return {
      isArchived: false,
      status: LeadStatus.NEW,
      createdAt: { lte: arrivedBy },
      ...(readAll ? {} : { assignedToUserId: userId }),
      statusHistory: {
        none: {
          newStatus: { not: LeadStatus.NEW },
        },
      },
    };
  }
}
