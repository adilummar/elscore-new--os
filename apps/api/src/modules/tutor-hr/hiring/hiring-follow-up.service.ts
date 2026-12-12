import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';

import { ASSIGNABLE_ROLE_CODES } from './hiring-demo.service';
import {
  CancelTutorFollowUpDto,
  CompleteTutorFollowUpDto,
  CreateTutorFollowUpDto,
  FollowUpView,
  ListTutorFollowUpsQueryDto,
  RescheduleTutorFollowUpDto,
} from './hiring-follow-up.dto';

/** Small allowance for clock drift between the browser and the server. */
const CLOCK_SKEW_MS = 5 * 60_000;
/** The due reminder goes out this long before the follow-up time. */
const REMINDER_LEAD_MS = 10 * 60_000;
const SCAN_BATCH = 200;
const LIST_LIMIT = 200;

const userSelect = { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } } as const;
const leadSelect = {
  select: {
    id: true, businessId: true, firstName: true, lastName: true, phone: true,
    hiringStage: true, leadStatus: true, decision: true, deletedAt: true,
  },
} as const;

/** Start and end of "today" in the business time zone, as UTC instants. */
export function dayBounds(now: Date, timeZone: string): { start: Date; end: Date } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(now).map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = asUtc - Math.floor(now.getTime() / 1000) * 1000; // zone offset at `now`
  const start = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset);
  return { start, end: new Date(start.getTime() + 86_400_000 - 1) };
}

/** "Mon 14 Dec, 5:30 PM" in the business time zone, for notification text. */
export function reminderTime(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
    .format(at).replace(/\b(am|pm)\b/, (m) => m.toUpperCase());
}

/**
 * Tutor HR follow-ups: planned contacts with a candidate, like Sales follow-ups.
 * Anyone with tutor_lead.update schedules one; the assignee, the person who scheduled it,
 * or a Tutor Head / HR Manager (tutor_hiring.read-all) completes, reschedules or cancels it.
 */
@Injectable()
export class HiringFollowUpService {
  private readonly logger = new Logger(HiringFollowUpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
    private readonly config: ConfigService,
  ) {}

  private timeZone() {
    return this.config.get<string>('crm.businessTimezone') ?? 'Asia/Dubai';
  }

  private canReadAll(userId: string) {
    return this.rbac.hasPermissions(userId, ['tutor_hiring.read-all']);
  }

  private name(l: { firstName: string; lastName: string; businessId: string }) {
    return `${l.firstName} ${l.lastName}`.trim() || l.businessId;
  }

  private assertFuture(at: Date, what: string) {
    if (Number.isNaN(at.getTime())) throw new BadRequestException(`${what} is not a valid date`);
    if (at.getTime() < Date.now() - CLOCK_SKEW_MS) throw new BadRequestException(`${what} must be in the future`);
  }

  private async assertAssignable(userId: string) {
    const u = await this.prisma.user.findFirst({
      where: { id: userId, status: 'ACTIVE', userRoles: { some: { role: { code: { in: ASSIGNABLE_ROLE_CODES } } } } },
      select: { id: true },
    });
    if (!u) throw new BadRequestException('A follow-up can be assigned to the Tutor Head, an HR Manager or an HR Executive');
  }

  private async loadOpen(id: string, userId: string) {
    const f = await this.prisma.tutorLeadFollowUp.findUnique({ where: { id }, include: { tutorLead: leadSelect } });
    if (!f) throw new NotFoundException('Follow-up not found');
    if (f.status !== 'SCHEDULED') throw new BadRequestException('This follow-up is already closed');
    if (f.assignedToUserId !== userId && f.createdByUserId !== userId && !(await this.canReadAll(userId))) {
      throw new ForbiddenException('Only the person it is assigned to, the person who scheduled it, or the Tutor Head can change this follow-up');
    }
    return f;
  }

  /** Creates the row; used by schedule, by "complete and schedule next", and by Log call. */
  async createInTx(tx: PrismaTxClient, data: { tutorLeadId: string; assignedToUserId: string; scheduledAt: Date; purpose: string | null }, actorUserId: string, source: string) {
    const f = await tx.tutorLeadFollowUp.create({ data: { ...data, createdByUserId: actorUserId } });
    await this.audit.recordInTx(tx, {
      entityType: 'TutorLead', entityId: data.tutorLeadId, action: 'TUTOR_FOLLOW_UP_SCHEDULED', actorUserId,
      newValue: { followUpId: f.id, scheduledAt: data.scheduledAt.toISOString(), assignedToUserId: data.assignedToUserId, purpose: data.purpose },
      metadata: { source },
    });
    return f;
  }

  async schedule(tutorLeadId: string, dto: CreateTutorFollowUpDto, actorUserId: string) {
    const lead = await this.prisma.tutorLead.findFirst({ where: { id: tutorLeadId, deletedAt: null }, select: { id: true } });
    if (!lead) throw new NotFoundException('Candidate not found');
    const scheduledAt = new Date(dto.scheduledAt);
    this.assertFuture(scheduledAt, 'Follow-up time');
    const assignedToUserId = dto.assignedToUserId ?? actorUserId;
    if (assignedToUserId !== actorUserId) await this.assertAssignable(assignedToUserId);
    return this.prisma.$transaction((tx: PrismaTxClient) =>
      this.createInTx(tx, { tutorLeadId, assignedToUserId, scheduledAt, purpose: dto.purpose?.trim() || null }, actorUserId, 'MANUAL'));
  }

  async complete(id: string, dto: CompleteTutorFollowUpDto, actorUserId: string) {
    const f = await this.loadOpen(id, actorUserId);
    const outcome = dto.outcome.trim();
    if (outcome.length < 2) throw new BadRequestException('Write what happened');
    const next = dto.nextFollowUpAt ? new Date(dto.nextFollowUpAt) : null;
    if (next) this.assertFuture(next, 'Next follow-up time');
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const now = new Date();
      const res = await tx.tutorLeadFollowUp.updateMany({
        where: { id, status: 'SCHEDULED' },
        data: { status: 'COMPLETED', outcome, completedAt: now, completedByUserId: actorUserId },
      });
      if (res.count !== 1) throw new ConflictException('This follow-up was changed at the same time; reload');
      await this.audit.recordInTx(tx, {
        entityType: 'TutorLead', entityId: f.tutorLeadId, action: 'TUTOR_FOLLOW_UP_COMPLETED', actorUserId, reason: outcome,
        metadata: { followUpId: id, scheduledAt: f.scheduledAt.toISOString() },
      });
      const nextFollowUp = next
        ? await this.createInTx(tx, { tutorLeadId: f.tutorLeadId, assignedToUserId: f.assignedToUserId, scheduledAt: next, purpose: dto.nextPurpose?.trim() || null }, actorUserId, 'NEXT')
        : null;
      return { id, status: 'COMPLETED' as const, nextFollowUp };
    });
  }

  async reschedule(id: string, dto: RescheduleTutorFollowUpDto, actorUserId: string) {
    const f = await this.loadOpen(id, actorUserId);
    const scheduledAt = new Date(dto.scheduledAt);
    this.assertFuture(scheduledAt, 'New time');
    const assignedToUserId = dto.assignedToUserId ?? f.assignedToUserId;
    if (assignedToUserId !== f.assignedToUserId) await this.assertAssignable(assignedToUserId);
    if (scheduledAt.getTime() === f.scheduledAt.getTime() && assignedToUserId === f.assignedToUserId) throw new BadRequestException('Nothing changed');
    const reason = dto.reason.trim();
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const res = await tx.tutorLeadFollowUp.updateMany({
        where: { id, status: 'SCHEDULED', scheduledAt: f.scheduledAt },
        data: { scheduledAt, assignedToUserId, reminderSentAt: null },
      });
      if (res.count !== 1) throw new ConflictException('This follow-up was changed at the same time; reload');
      await tx.tutorLeadFollowUpHistory.create({
        data: { followUpId: id, previousScheduledAt: f.scheduledAt, newScheduledAt: scheduledAt, reason, changedByUserId: actorUserId },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'TutorLead', entityId: f.tutorLeadId, action: 'TUTOR_FOLLOW_UP_RESCHEDULED', actorUserId, reason,
        oldValue: { scheduledAt: f.scheduledAt.toISOString(), assignedToUserId: f.assignedToUserId },
        newValue: { scheduledAt: scheduledAt.toISOString(), assignedToUserId },
        metadata: { followUpId: id },
      });
      return { id, scheduledAt, assignedToUserId };
    });
  }

  async cancel(id: string, dto: CancelTutorFollowUpDto, actorUserId: string) {
    const f = await this.loadOpen(id, actorUserId);
    const reason = dto.reason.trim();
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const res = await tx.tutorLeadFollowUp.updateMany({
        where: { id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', outcome: reason, completedAt: new Date(), completedByUserId: actorUserId },
      });
      if (res.count !== 1) throw new ConflictException('This follow-up was changed at the same time; reload');
      await this.audit.recordInTx(tx, {
        entityType: 'TutorLead', entityId: f.tutorLeadId, action: 'TUTOR_FOLLOW_UP_CANCELLED', actorUserId, reason,
        metadata: { followUpId: id, scheduledAt: f.scheduledAt.toISOString() },
      });
      return { id, status: 'CANCELLED' as const };
    });
  }

  // ── Reads ─────────────────────────────────────────────────────────────────

  listForCandidate(tutorLeadId: string) {
    return this.prisma.tutorLeadFollowUp.findMany({
      where: { tutorLeadId },
      orderBy: [{ status: 'asc' }, { scheduledAt: 'desc' }],
      include: {
        assignedTo: userSelect, createdBy: userSelect, completedBy: userSelect,
        history: { orderBy: { changedAt: 'desc' }, include: { changedBy: userSelect } },
      },
    });
  }

  private viewWhere(view: FollowUpView, now: Date): Prisma.TutorLeadFollowUpWhereInput {
    const { end } = dayBounds(now, this.timeZone());
    switch (view) {
      case 'OVERDUE': return { status: 'SCHEDULED', scheduledAt: { lt: now } };
      case 'TODAY': return { status: 'SCHEDULED', scheduledAt: { gte: now, lte: end } };
      case 'UPCOMING': return { status: 'SCHEDULED', scheduledAt: { gt: end } };
      case 'DONE': return { status: { in: ['COMPLETED', 'CANCELLED'] } };
    }
  }

  private async scopeWhere(scope: 'mine' | 'all' | undefined, userId: string) {
    const all = scope === 'all' && (await this.canReadAll(userId));
    return { all, where: (all ? {} : { assignedToUserId: userId }) as Prisma.TutorLeadFollowUpWhereInput };
  }

  async list(q: ListTutorFollowUpsQueryDto, userId: string, now = new Date()) {
    const view = q.view ?? 'OVERDUE';
    const { all, where } = await this.scopeWhere(q.scope, userId);
    const rows = await this.prisma.tutorLeadFollowUp.findMany({
      where: { ...where, ...this.viewWhere(view, now), tutorLead: { deletedAt: null } },
      orderBy: view === 'DONE' ? { completedAt: 'desc' } : { scheduledAt: 'asc' },
      take: LIST_LIMIT,
      include: { tutorLead: leadSelect, assignedTo: userSelect, createdBy: userSelect, completedBy: userSelect },
    });
    return { view, scope: all ? 'all' : 'mine', items: rows.map((r) => ({ ...r, candidateName: this.name(r.tutorLead) })) };
  }

  async summary(userId: string, scope?: 'mine' | 'all', now = new Date()) {
    const { all, where } = await this.scopeWhere(scope, userId);
    const count = (view: FollowUpView) =>
      this.prisma.tutorLeadFollowUp.count({ where: { ...where, ...this.viewWhere(view, now), tutorLead: { deletedAt: null } } });
    const [overdue, today, upcoming] = await Promise.all([count('OVERDUE'), count('TODAY'), count('UPCOMING')]);
    return { scope: all ? 'all' : 'mine', canSeeAll: await this.canReadAll(userId), overdue, today, upcoming };
  }

  // ── Reminders (run by the Tutor HR queue scan) ────────────────────────────

  /** Writes one in-app notification to the assignee when a follow-up is about to be due. */
  async notifyDue(now: Date = new Date()): Promise<{ reminded: number }> {
    const due = await this.prisma.tutorLeadFollowUp.findMany({
      where: { status: 'SCHEDULED', reminderSentAt: null, scheduledAt: { lte: new Date(now.getTime() + REMINDER_LEAD_MS) }, tutorLead: { deletedAt: null } },
      include: { tutorLead: leadSelect },
      orderBy: { scheduledAt: 'asc' },
      take: SCAN_BATCH,
    });
    let reminded = 0;
    for (const f of due) {
      try {
        await this.prisma.$transaction(async (tx: PrismaTxClient) => {
          const res = await tx.tutorLeadFollowUp.updateMany({ where: { id: f.id, reminderSentAt: null, status: 'SCHEDULED' }, data: { reminderSentAt: now } });
          if (res.count !== 1) return;
          const late = f.scheduledAt.getTime() < now.getTime();
          await tx.notification.create({
            data: {
              recipientUserId: f.assignedToUserId,
              type: 'TUTOR_FOLLOW_UP_DUE',
              dedupeKey: `tutor-follow-up-due:${f.id}:${f.scheduledAt.getTime()}`,
              entityType: 'TutorLead',
              entityId: f.tutorLeadId,
              action: `/tutor-hr/hiring/candidates/${f.tutorLeadId}`,
              message: `Follow-up with ${this.name(f.tutorLead)} (${f.tutorLead.businessId}) ${late ? 'was due' : 'is due'} at ${reminderTime(f.scheduledAt, this.timeZone())}.${f.purpose ? ` ${f.purpose}` : ''}`.slice(0, 500),
            },
          });
          reminded++;
        });
      } catch (e) {
        this.logger.error(`Follow-up reminder failed for ${f.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return { reminded };
  }
}
