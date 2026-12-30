import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { businessDateKey, formatIndiaDateTime } from '../../common/time/business-time';
import { OPEN_STATUSES } from '../analytics/sales-overview';

import { AlertsService, fullName } from './alerts.service';

const HOUR = 3_600_000;

/** How long before someone is reminded. */
export const LATE = {
  /** A new lead nobody contacted, or a completed demo with no quotation. */
  salesHours: 24,
  /** A demo this close with no tutor or no link sent. */
  demoHours: 3,
  /** A Mentor who has not finished the first stage. */
  mentorHours: 48,
  /** Work that was already late long before is left to the daily summary, so nobody gets a flood of old alerts. */
  windowHours: 24,
} as const;

/** Reminds people when work stops moving. Safe to run as often as you like: every reminder is keyed. */
@Injectable()
export class LateWorkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
  ) {}

  async run(now: Date = new Date()): Promise<void> {
    await this.alerts.safely('new leads not contacted', () => this.newLeads(now));
    await this.alerts.safely('demos without quotation', () => this.demosNotQuoted(now));
    await this.alerts.safely('demos not ready', () => this.demosNotReady(now));
    await this.alerts.safely('mentor not started', () => this.mentorNotStarted(now));
  }

  private window(now: Date, hours: number) {
    return { gt: new Date(now.getTime() - (hours + LATE.windowHours) * HOUR), lte: new Date(now.getTime() - hours * HOUR) };
  }

  private async newLeads(now: Date) {
    const leads = await this.prisma.lead.findMany({
      where: { isArchived: false, status: 'NEW', assignedToUserId: { not: null }, createdAt: this.window(now, LATE.salesHours) },
      select: { id: true, firstName: true, lastName: true, businessId: true, assignedToUserId: true },
    });
    for (const l of leads) {
      await this.alerts.deliver({
        type: 'LEAD_NOT_CONTACTED', entityType: 'Lead', entityId: l.id, action: `/leads/${l.id}`,
        message: `${fullName(l) || l.businessId} has waited a day for the first contact.`,
        to: [l.assignedToUserId], key: `lead-not-contacted:${l.id}`,
      });
    }
  }

  private async demosNotQuoted(now: Date) {
    const moves = await this.prisma.leadStatusHistory.findMany({
      where: { newStatus: 'DEMO_COMPLETED', changedAt: this.window(now, LATE.salesHours), lead: notQuoted },
      distinct: ['leadId'],
      select: { lead: { select: { id: true, assignedToUserId: true, students: { where: { Quotation: { none: {} } }, select: { firstName: true, lastName: true, demos: { where: { status: 'COMPLETED' }, orderBy: { scheduledAt: 'desc' }, take: 1, select: { id: true } } } } } } },
    });
    for (const { lead } of moves) {
      for (const s of lead.students) {
        const demo = s.demos[0];
        if (!demo) continue;
        await this.alerts.deliver({
          type: 'QUOTATION_LATE', entityType: 'demo', entityId: demo.id, action: `/leads/${lead.id}`,
          message: `${fullName(s)} finished the demo a day ago and has no quotation yet.`,
          to: [lead.assignedToUserId], key: `quotation-late:${demo.id}`,
        });
      }
    }
  }

  private async demosNotReady(now: Date) {
    const rows = await this.prisma.demoBooking.findMany({
      where: {
        status: { in: ['SCHEDULED', 'ASSIGNED'] },
        scheduledDate: { gt: now, lte: new Date(now.getTime() + LATE.demoHours * HOUR) },
        // A demo booked at short notice gets half an hour first.
        createdAt: { lt: new Date(now.getTime() - HOUR / 2) },
      },
      select: { id: true, legacyDemoId: true, scheduledDate: true, coordinatorId: true, linkSharedAt: true, student: { select: { firstName: true, lastName: true } } },
    });
    if (rows.length === 0) return;
    const demos = await this.prisma.demo.findMany({ where: { id: { in: rows.map((r) => r.legacyDemoId ?? r.id) } }, select: { id: true, tutorId: true, status: true } });
    const heads = await this.alerts.usersWithRole('DEMO_HEAD');
    for (const r of rows) {
      const demo = demos.find((d) => d.id === (r.legacyDemoId ?? r.id));
      if (!demo || (demo.status !== 'SCHEDULED' && demo.status !== 'ASSIGNED')) continue;
      const missing = !demo.tutorId ? 'has no tutor' : !r.linkSharedAt ? 'has no meeting link sent' : null;
      if (!missing) continue;
      await this.alerts.deliver({
        type: 'DEMO_NOT_READY', entityType: 'demo', entityId: demo.id, action: `/demos/${demo.id}`,
        message: `The demo of ${fullName(r.student)} at ${formatIndiaDateTime(r.scheduledDate)} ${missing}.`,
        to: [r.coordinatorId, ...heads], key: `demo-not-ready:${demo.id}:${r.scheduledDate.getTime()}`,
      });
    }
  }

  private async mentorNotStarted(now: Date) {
    const rows = await this.prisma.mentoringActivation.findMany({
      where: { status: 'ACTIVATION_IN_PROGRESS', currentStage: 1, currentMentorUserId: { not: null }, assignments: { some: { endedAt: null, startedAt: this.window(now, LATE.mentorHours) } } },
      select: { id: true, currentMentorUserId: true, student: { select: { firstName: true, lastName: true } } },
    });
    if (rows.length === 0) return;
    const heads = await this.alerts.usersWithRole('MENTORING_HEAD');
    for (const r of rows) {
      await this.alerts.deliver({
        type: 'MENTOR_NOT_STARTED', entityType: 'MentoringActivation', entityId: r.id, action: `/mentoring/students/${r.id}`,
        message: `${fullName(r.student)} has waited two days in Stage 1.`,
        to: [r.currentMentorUserId, ...heads], key: `mentor-not-started:${r.id}:${r.currentMentorUserId}`,
      });
    }
  }

  /** One line for the Sales Head each morning, in place of one alert per late lead. */
  async salesHeadSummary(now: Date = new Date()): Promise<void> {
    const live = { isArchived: false } satisfies Prisma.LeadWhereInput;
    const dayAgo = new Date(now.getTime() - 24 * HOUR);
    const [toVerify, followUps, notContacted, quotations, noOwner] = await Promise.all([
      this.prisma.quotation.count({ where: { headCheck: 'PENDING', sentToFinanceAt: null, lead: live } }),
      this.prisma.lead.count({ where: { ...live, followUps: { some: { OR: [{ status: 'OVERDUE' }, { status: 'SCHEDULED', scheduledAt: { lt: now } }] } } } }),
      this.prisma.lead.count({ where: { ...live, status: 'NEW', createdAt: { lt: dayAgo } } }),
      this.prisma.lead.count({ where: { ...live, status: 'DEMO_COMPLETED', Quotation: { none: {} } } }),
      this.prisma.lead.count({ where: { ...live, status: { in: OPEN_STATUSES }, assignedToUserId: null } }),
    ]);
    const parts = [
      [toVerify, 'quotation to verify', 'quotations to verify'],
      [followUps, 'overdue follow-up', 'overdue follow-ups'],
      [notContacted, 'new lead not contacted for a day', 'new leads not contacted for a day'],
      [quotations, 'demo done with no quotation', 'demos done with no quotation'],
      [noOwner, 'lead with no owner', 'leads with no owner'],
    ].filter(([n]) => (n as number) > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
    if (parts.length === 0) return;
    const today = businessDateKey(now);
    await this.alerts.deliver({
      type: 'SALES_DAILY_SUMMARY', entityType: 'Report', entityId: today, action: '/reports',
      message: `Late in Sales today: ${parts.join(', ')}.`,
      to: await this.alerts.usersWithRole('SALES_HEAD'), key: `sales-summary:${today}`,
    });
  }
}

const notQuoted = { isArchived: false, status: 'DEMO_COMPLETED', assignedToUserId: { not: null } } satisfies Prisma.LeadWhereInput;
