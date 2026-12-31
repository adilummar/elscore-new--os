import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../common/prisma/prisma.service';

export interface AlertInput {
  type: string;
  message: string;
  /** The page the alert opens. */
  action: string;
  entityType: string;
  entityId: string;
  to: Array<string | null | undefined>;
  /** Never told about their own action. */
  except?: string | null;
  /** Sent once per person per key. */
  key?: string;
}

/** Creates in-app alerts. A failed alert is logged and never undoes the work it is about. */
@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Creates the alert for each person, and says how many were new. Throws when the database refuses, so a job can retry. */
  async deliver(a: AlertInput): Promise<number> {
    const to = [...new Set(a.to.filter((id): id is string => !!id && id !== a.except))];
    if (to.length === 0) return 0;
    const { count } = await this.prisma.notification.createMany({
      data: to.map((recipientUserId) => ({
        recipientUserId,
        type: a.type,
        entityType: a.entityType,
        entityId: a.entityId,
        action: a.action,
        message: a.message,
        dedupeKey: a.key ? `${a.key}:${recipientUserId}` : null,
      })),
      skipDuplicates: true,
    });
    return count;
  }

  /** For alerts sent after someone's action: the action has already been saved and must succeed either way. */
  async safely(what: string, fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      this.logger.error(`Alert "${what}" failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async usersWithRole(code: string): Promise<string[]> {
    const rows = await this.prisma.user.findMany({ where: { status: 'ACTIVE', userRoles: { some: { role: { code } } } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  // ── Leads ───────────────────────────────────────────────────────────────────

  /** Tells the counsellor who now owns the lead, or the Sales Heads when nobody does. */
  async leadOwned(leadId: string, actorUserId: string): Promise<void> {
    await this.safely('lead owner', async () => {
      const lead = await this.prisma.lead.findUnique({ where: { id: leadId }, select: { firstName: true, lastName: true, businessId: true, status: true, assignedToUserId: true } });
      if (!lead) return;
      const name = fullName(lead) || lead.businessId;
      const about = { entityType: 'Lead', entityId: leadId, action: `/leads/${leadId}`, except: actorUserId };
      if (!lead.assignedToUserId) {
        await this.deliver({ ...about, type: 'LEAD_NO_OWNER', message: `New lead with no owner: ${name}. Choose a counsellor.`, to: await this.usersWithRole('SALES_HEAD') });
      } else if (lead.status === 'NEW') {
        await this.deliver({ ...about, type: 'LEAD_NEW', message: `New lead: ${name}. Contact the family.`, to: [lead.assignedToUserId] });
      } else {
        await this.deliver({ ...about, type: 'LEAD_ASSIGNED', message: `${name} is now your lead.`, to: [lead.assignedToUserId] });
      }
    });
  }

  /** The family of an existing lead sent a new enquiry: its counsellor is told, or the Sales Heads when it has none. */
  async leadEnquiredAgain(leadId: string): Promise<void> {
    await this.safely('lead enquired again', async () => {
      const lead = await this.prisma.lead.findUnique({ where: { id: leadId }, select: { firstName: true, lastName: true, businessId: true, assignedToUserId: true } });
      if (!lead) return;
      if (!lead.assignedToUserId) return this.leadOwned(leadId, 'SYSTEM');
      await this.deliver({
        type: 'LEAD_ENQUIRED_AGAIN', entityType: 'Lead', entityId: leadId, action: `/leads/${leadId}`,
        message: `${fullName(lead) || lead.businessId} enquired again. Contact the family.`, to: [lead.assignedToUserId],
      });
    });
  }

  /** Many leads given out at once: one alert for each person, with the number of leads. */
  async leadsOwned(given: Array<{ leadId: string; userId: string }>, actorUserId: string): Promise<void> {
    const byUser = new Map<string, string[]>();
    for (const g of given) byUser.set(g.userId, [...(byUser.get(g.userId) ?? []), g.leadId]);
    for (const [userId, ids] of byUser) {
      if (ids.length === 1) await this.leadOwned(ids[0]!, actorUserId);
      else await this.safely('many leads', () => this.deliver({ type: 'LEAD_ASSIGNED', entityType: 'Lead', entityId: ids[0]!, action: '/leads', message: `${ids.length} leads are now yours.`, to: [userId], except: actorUserId }));
    }
  }

  // ── Leave ───────────────────────────────────────────────────────────────────

  /** Tells the people who approve leave. The CEO is told only when nobody else can approve it. */
  async leaveRequested(requestId: string, actorUserId: string): Promise<void> {
    await this.safely('leave requested', async () => {
      const r = await this.prisma.employeeLeaveRequest.findUnique({
        where: { id: requestId },
        select: { startDate: true, endDate: true, employee: { select: { firstName: true, lastName: true } } },
      });
      if (!r) return;
      const users = await this.prisma.user.findMany({
        where: { id: { not: actorUserId }, status: 'ACTIVE', userRoles: { some: { role: { permissions: { some: { permission: { code: 'leave.manage' } } } } } } },
        select: { id: true, userRoles: { select: { role: { select: { code: true } } } } },
      });
      const others = users.filter((u) => !u.userRoles.some((x) => x.role.code === 'CEO'));
      await this.deliver({
        type: 'LEAVE_REQUESTED', entityType: 'LeaveRequest', entityId: requestId, action: '/leaves',
        message: `${fullName(r.employee)} asked for leave: ${dateRange(r.startDate, r.endDate)}.`,
        to: (others.length ? others : users).map((u) => u.id),
      });
    });
  }

  async leaveDecided(requestId: string, actorUserId: string): Promise<void> {
    await this.safely('leave decided', async () => {
      const r = await this.prisma.employeeLeaveRequest.findUnique({
        where: { id: requestId },
        select: { startDate: true, endDate: true, status: true, employee: { select: { userId: true } } },
      });
      if (!r || (r.status !== 'APPROVED' && r.status !== 'REJECTED')) return;
      await this.deliver({
        type: 'LEAVE_DECIDED', entityType: 'LeaveRequest', entityId: requestId, action: '/leaves',
        message: `Your leave for ${dateRange(r.startDate, r.endDate)} was ${r.status === 'APPROVED' ? 'approved' : 'rejected'}.`,
        to: [r.employee.userId],
        except: actorUserId,
      });
    });
  }
}

export function fullName(p: { firstName?: string | null; lastName?: string | null }): string {
  return [p.firstName, p.lastName].map((x) => x?.trim()).filter(Boolean).join(' ');
}

const day = (d: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${d}T00:00:00Z`));

/** "2 Jan 2027" or "2 Jan 2027 to 4 Jan 2027", from YYYY-MM-DD. */
export function dateRange(from: string, to: string): string {
  return from === to ? day(from) : `${day(from)} to ${day(to)}`;
}
