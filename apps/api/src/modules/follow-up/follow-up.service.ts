import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FollowUpStatus, LeadStatus } from '@prisma/client';
import { Queue } from 'bullmq';
import { endOfDay, startOfDay } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';

import { AuditService } from '../../common/audit/audit.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { decodeCursor, encodeCursor, pageStart } from '../../common/pagination/paginate.util';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { JOBS, QUEUES } from '../../common/queue/queue.constants';

import { CompleteFollowUpDto } from './dto/complete-follow-up.dto';
import { CreateFollowUpDto } from './dto/create-follow-up.dto';
import { FollowUpQueryDto } from './dto/follow-up-query.dto';
import { RescheduleFollowUpDto } from './dto/reschedule-follow-up.dto';
import { UpdateFollowUpDto } from './dto/update-follow-up.dto';
import { leadsWithPaymentPending } from './payment-pending';

/** Time allowed between choosing "now" in the form and saving it. */
const PAST_GRACE_MS = 5 * 60_000;

/** A follow-up is always for now or later (owner decision 2026-12-29). */
function upcoming(value: string): Date {
  const at = new Date(value);
  if (at.getTime() < Date.now() - PAST_GRACE_MS) {
    throw new BadRequestException('This date or time has already passed. Choose a later one.');
  }
  return at;
}

/** Follow-ups of an archived lead are kept but not listed or counted, so they come back when the lead is unarchived. */
const liveLeads = (ownerUserId?: string) => ({ lead: { isArchived: false, ...(ownerUserId ? { assignedToUserId: ownerUserId } : {}) } });

@Injectable()
export class FollowUpService {
  private readonly logger = new Logger(FollowUpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idGen: IdGeneratorService,
    private readonly config: ConfigService,
    @InjectQueue(QUEUES.DEADLINE_MONITOR) private readonly deadlineQueue: Queue,
  ) {}

  private getTimezone(): string {
    return this.config.get<string>('crm.businessTimezone') ?? 'Asia/Dubai';
  }

  private getTodayBounds(): { start: Date; end: Date } {
    const tz = this.getTimezone();
    const nowInTz = toZonedTime(new Date(), tz);
    return {
      start: fromZonedTime(startOfDay(nowInTz), tz),
      end: fromZonedTime(endOfDay(nowInTz), tz),
    };
  }

  private async checkLeadAccess(leadId: string, userId: string, hasReadAll: boolean) {
    const lead = await this.prisma.lead.findUnique({
      where: { id: leadId },
      select: { id: true, isArchived: true, assignedToUserId: true },
    });
    if (!lead) throw new NotFoundException('Lead not found');
    if (!hasReadAll && lead.assignedToUserId !== userId) {
      throw new ForbiddenException('You do not have access to this lead');
    }
    return lead;
  }

  private async checkFollowUpAccess(
    fupId: string,
    leadId: string,
    userId: string,
    hasReadAll: boolean,
    opts: { requiresMutation?: boolean } = {},
  ) {
    await this.checkLeadAccess(leadId, userId, hasReadAll);
    const fup = await this.prisma.followUp.findFirst({
      where: { id: fupId, leadId },
      include: { rescheduleHistory: { orderBy: { rescheduledAt: 'asc' } } },
    });
    if (!fup) throw new NotFoundException('Follow-up not found');
    if (opts.requiresMutation) {
      if (fup.status === FollowUpStatus.COMPLETED) {
        throw new ForbiddenException('Follow-up is already completed and cannot be modified');
      }
      const lead = await this.prisma.lead.findUnique({
        where: { id: leadId },
        select: { assignedToUserId: true },
      });
      if (!hasReadAll && lead?.assignedToUserId !== userId) {
        throw new ForbiddenException('You are not the current owner of this lead');
      }
    }
    return fup;
  }

  private async scheduleBullMqJobs(fup: { id: string; scheduledAt: Date }) {
    const reminderJobId = 'followup-reminder-' + fup.id;
    const overdueJobId = 'followup-overdue-' + fup.id;
    const now = Date.now();
    const scheduledMs = fup.scheduledAt.getTime();
    const reminderDelay = scheduledMs - now - 10 * 60_000;
    const overdueDelay = Math.max(0, scheduledMs - now + 60_000);

    if (reminderDelay > 0) {
      try {
        await this.deadlineQueue.add(
          JOBS.FOLLOWUP_REMINDER,
          { idempotencyKey: reminderJobId, followUpId: fup.id },
          { delay: reminderDelay, jobId: reminderJobId },
        );
      } catch (err) {
        this.logger.warn('Failed to schedule reminder for FUP ' + fup.id + ': ' + String(err));
      }
    } else {
      this.logger.log('FUP ' + fup.id + ' scheduled soon — skipping reminder job');
    }
    try {
      await this.deadlineQueue.add(
        JOBS.FOLLOWUP_OVERDUE,
        { idempotencyKey: overdueJobId, followUpId: fup.id },
        { delay: overdueDelay, jobId: overdueJobId },
      );
    } catch (err) {
      this.logger.warn('Failed to schedule overdue job for FUP ' + fup.id + ': ' + String(err));
    }
    try {
      await this.prisma.followUp.update({
        where: { id: fup.id },
        data: { reminderJobId: reminderDelay > 0 ? reminderJobId : null, overdueJobId },
      });
    } catch (err) {
      this.logger.warn('Failed to persist job IDs for FUP ' + fup.id + ': ' + String(err));
    }
  }

  private async cancelBullMqJobs(fup: { reminderJobId: string | null; overdueJobId: string | null }) {
    if (fup.reminderJobId) {
      try { const j = await this.deadlineQueue.getJob(fup.reminderJobId); await j?.remove(); } catch { /* ignore */ }
    }
    if (fup.overdueJobId) {
      try { const j = await this.deadlineQueue.getJob(fup.overdueJobId); await j?.remove(); } catch { /* ignore */ }
    }
  }

  async create(leadId: string, dto: CreateFollowUpDto, actorUserId: string, hasReadAll: boolean) {
    const lead = await this.checkLeadAccess(leadId, actorUserId, hasReadAll);
    if (lead.isArchived) throw new BadRequestException('Cannot create a follow-up for an archived lead');

    const existingActive = await this.prisma.followUp.findFirst({
      where: { leadId, status: { in: [FollowUpStatus.SCHEDULED, FollowUpStatus.OVERDUE] } },
      select: { id: true, businessId: true, status: true },
    });
    if (existingActive) {
      if (existingActive.status === FollowUpStatus.OVERDUE) {
        throw new ConflictException('An overdue follow-up (' + existingActive.businessId + ') exists. Complete or reschedule it first.');
      }
      throw new ConflictException('An active follow-up (' + existingActive.businessId + ') already exists for this lead.');
    }

    const scheduledAt = upcoming(dto.scheduledAt);
    const newFup = await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const businessId = await this.idGen.nextIdInTx(tx, 'FUP');
      const fup = await tx.followUp.create({
        data: { businessId, leadId, createdByUserId: actorUserId, scheduledAt, classification: dto.classification, remarks: dto.remarks, status: FollowUpStatus.SCHEDULED },
      });
      await tx.lead.update({ where: { id: leadId }, data: { requiresFollowUp: true } });
      await this.audit.recordInTx(tx, { entityType: 'FollowUp', entityId: fup.id, action: 'FOLLOW_UP_CREATED', actorUserId, newValue: { businessId, scheduledAt: scheduledAt.toISOString(), leadId } });
      return fup;
    });

    void this.scheduleBullMqJobs(newFup);
    return newFup;
  }

  async complete(leadId: string, fupId: string, dto: CompleteFollowUpDto, actorUserId: string, hasReadAll: boolean) {
      const fup = await this.checkFollowUpAccess(fupId, leadId, actorUserId, hasReadAll, { requiresMutation: true });
    const nextScheduledAt = dto.nextFollowUpAt ? upcoming(dto.nextFollowUpAt) : null;
    let nextFupForJobs: { id: string; scheduledAt: Date } | null = null;
    const completedFup = await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const updated = await tx.followUp.update({
        where: { id: fupId },
        data: { status: FollowUpStatus.COMPLETED, completedAt: new Date(), completedByUserId: actorUserId, classification: dto.classification ?? fup.classification, completionRemarks: dto.remarks ?? fup.completionRemarks },
      });
      const hasNextInDto = !!nextScheduledAt;
      const otherActive = await tx.followUp.findFirst({
        where: { leadId, id: { not: fupId }, status: { in: [FollowUpStatus.SCHEDULED, FollowUpStatus.OVERDUE] } },
        select: { id: true },
      });
      if (!otherActive && !hasNextInDto) {
        await tx.lead.update({ where: { id: leadId }, data: { requiresFollowUp: false, currentClassification: dto.classification ?? fup.classification } });
      } else {
        await tx.lead.update({ where: { id: leadId }, data: { currentClassification: dto.classification ?? fup.classification } });
      }
      await this.audit.recordInTx(tx, { entityType: 'FollowUp', entityId: fupId, action: 'FOLLOW_UP_COMPLETED', actorUserId, newValue: { status: 'COMPLETED', classification: dto.classification ?? fup.classification } });

      if (nextScheduledAt) {
        const nextBusinessId = await this.idGen.nextIdInTx(tx, 'FUP');
        const createdNext = await tx.followUp.create({
          data: { businessId: nextBusinessId, leadId, createdByUserId: actorUserId, scheduledAt: nextScheduledAt, remarks: dto.nextFollowUpRemarks, status: FollowUpStatus.SCHEDULED },
        });
        await tx.lead.update({ where: { id: leadId }, data: { requiresFollowUp: true } });
        await this.audit.recordInTx(tx, { entityType: 'FollowUp', entityId: createdNext.id, action: 'FOLLOW_UP_CREATED', actorUserId, newValue: { businessId: nextBusinessId } });
        nextFupForJobs = { id: createdNext.id, scheduledAt: createdNext.scheduledAt };
      }
      return updated;
    });

    void this.cancelBullMqJobs(fup);
    if (nextFupForJobs) void this.scheduleBullMqJobs(nextFupForJobs);
    return { followUp: completedFup, nextFollowUp: nextFupForJobs };
  }

  async reschedule(leadId: string, fupId: string, dto: RescheduleFollowUpDto, actorUserId: string, hasReadAll: boolean) {
    const fup = await this.checkFollowUpAccess(fupId, leadId, actorUserId, hasReadAll, { requiresMutation: true });
    const newScheduledAt = upcoming(dto.newScheduledAt);
    const rescheduled = await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await tx.followUpRescheduleHistory.create({ data: { followUpId: fupId, previousScheduledAt: fup.scheduledAt, newScheduledAt, reason: dto.reason, rescheduledByUserId: actorUserId } });
      const updated = await tx.followUp.update({
        where: { id: fupId },
        data: { scheduledAt: newScheduledAt, status: FollowUpStatus.SCHEDULED, reminderJobId: null, overdueJobId: null },
        include: { rescheduleHistory: { orderBy: { rescheduledAt: 'asc' } } },
      });
      await this.audit.recordInTx(tx, { entityType: 'FollowUp', entityId: fupId, action: 'FOLLOW_UP_RESCHEDULED', actorUserId, newValue: { previousScheduledAt: fup.scheduledAt.toISOString(), newScheduledAt: newScheduledAt.toISOString() } });
      return updated;
    });
    void this.cancelBullMqJobs(fup);
    void this.scheduleBullMqJobs(rescheduled);
    return rescheduled;
  }

  async update(leadId: string, fupId: string, dto: UpdateFollowUpDto, actorUserId: string, hasReadAll: boolean) {
    await this.checkFollowUpAccess(fupId, leadId, actorUserId, hasReadAll, { requiresMutation: true });
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const updated = await tx.followUp.update({
        where: { id: fupId },
        data: {
          ...(dto.classification !== undefined && { classification: dto.classification }),
          ...(dto.remarks !== undefined && { remarks: dto.remarks }),
        },
      });
      await this.audit.recordInTx(tx, { entityType: 'FollowUp', entityId: fupId, action: 'FOLLOW_UP_UPDATED', actorUserId, newValue: { classification: dto.classification, remarks: dto.remarks } });
      return updated;
    });
  }

  async remove(leadId: string, fupId: string, actorUserId: string, hasReadAll: boolean): Promise<void> {
    const fup = await this.checkFollowUpAccess(fupId, leadId, actorUserId, hasReadAll, { requiresMutation: true });
    await this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await tx.followUp.delete({ where: { id: fupId } });
      const otherActive = await tx.followUp.findFirst({
        where: { leadId, status: { in: [FollowUpStatus.SCHEDULED, FollowUpStatus.OVERDUE] } },
        select: { id: true },
      });
      if (!otherActive) {
        await tx.lead.update({ where: { id: leadId }, data: { requiresFollowUp: false } });
      }
      await this.audit.recordInTx(tx, {
        entityType: 'FollowUp',
        entityId: fupId,
        action: 'FOLLOW_UP_DELETED',
        actorUserId,
        oldValue: {
          businessId: fup.businessId,
          leadId,
          status: fup.status,
          scheduledAt: fup.scheduledAt.toISOString(),
          classification: fup.classification,
          remarks: fup.remarks,
        },
      });
    });
    void this.cancelBullMqJobs(fup);
  }

  async findOne(leadId: string, fupId: string, userId: string, hasReadAll: boolean) {
    return this.checkFollowUpAccess(fupId, leadId, userId, hasReadAll);
  }

  async findByLead(leadId: string, userId: string, hasReadAll: boolean, query: FollowUpQueryDto) {
    await this.checkLeadAccess(leadId, userId, hasReadAll);
    const limit = query.limit ?? 20;
    const take = limit + 1;
    const cursorId = query.cursor ? decodeCursor(query.cursor) : undefined;
    const items = await this.prisma.followUp.findMany({
      where: { leadId, ...(query.status ? { status: query.status } : {}) },
      orderBy: { scheduledAt: 'asc' },
      take,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      include: { rescheduleHistory: { orderBy: { rescheduledAt: 'asc' } } },
    });
    const hasNextPage = items.length > limit;
    const data = hasNextPage ? items.slice(0, limit) : items;
    const nextCursor = hasNextPage && data.length > 0 ? encodeCursor(data[data.length - 1].id) : null;
    return { data, pagination: { nextCursor, hasNextPage, limit } };
  }

  async findAll(userId: string, hasReadAll: boolean, query: FollowUpQueryDto) {
    if (query.ownerUserId && query.ownerUserId !== userId && !hasReadAll) {
      throw new ForbiddenException('Only Sales Head can filter by ownerUserId');
    }
    if (query.leadId) {
      await this.checkLeadAccess(query.leadId, userId, hasReadAll);
    }
    const limit = query.limit ?? 20;
    const take = limit + 1;
    const { end: todayEnd } = this.getTodayBounds();
    const ownerFilter = liveLeads(hasReadAll ? query.ownerUserId : userId);
    let viewFilter: object = {};
    switch (query.view) {
      case 'today':
        // Everything to do today: what is overdue and what is due today (owner decision 2026-12-31).
        viewFilter = { scheduledAt: { lte: todayEnd }, status: { in: [FollowUpStatus.SCHEDULED, FollowUpStatus.OVERDUE] } };
        break;
      case 'later':
        viewFilter = { scheduledAt: { gt: todayEnd }, status: FollowUpStatus.SCHEDULED };
        break;
      case 'upcoming':
        viewFilter = { scheduledAt: { gt: new Date() }, status: FollowUpStatus.SCHEDULED };
        break;
      case 'overdue':
        viewFilter = { 
          OR: [
            { status: FollowUpStatus.OVERDUE },
            { status: FollowUpStatus.SCHEDULED, scheduledAt: { lt: new Date() } }
          ]
        };
        break;
      default:
        if (query.status) viewFilter = { status: query.status };
    }
    const where = { ...ownerFilter, ...viewFilter, ...(query.leadId ? { leadId: query.leadId } : {}) };
    const total = query.page ? await this.prisma.followUp.count({ where }) : undefined;
    const items = await this.prisma.followUp.findMany({
      where,
      orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
      take,
      ...pageStart(query, limit),
      include: {
        lead: { select: { businessId: true, firstName: true, lastName: true, primaryPhone: true, whatsappNumber: true, assignedToUserId: true, status: true, assignedToUser: { select: { email: true, employee: { select: { firstName: true, lastName: true } } } } } },
        createdByUser: { select: { id: true, email: true } },
      },
    });
    const hasNextPage = items.length > limit;
    const page = hasNextPage ? items.slice(0, limit) : items;
    const enrolled = page.filter((f) => f.lead.status === LeadStatus.ENROLLED).map((f) => f.leadId);
    const pending = await leadsWithPaymentPending(this.prisma, [...new Set(enrolled)]);
    const data = page.map((f) => ({ ...f, lead: { ...f.lead, paymentPending: pending.has(f.leadId) } }));
    const nextCursor = hasNextPage && data.length > 0 ? encodeCursor(data[data.length - 1].id) : null;
    return { data, pagination: { nextCursor, hasNextPage, limit, total } };
  }

  async getSummary(userId: string, hasReadAll: boolean, ownerUserId?: string) {
    if (ownerUserId && ownerUserId !== userId && !hasReadAll) {
      throw new ForbiddenException('Only Sales Head can filter by ownerUserId');
    }
    const { start: todayStart, end: todayEnd } = this.getTodayBounds();
    const ownerFilter = liveLeads(hasReadAll ? ownerUserId : userId);

    const [today, later, overdue, completedToday] = await Promise.all([
      this.prisma.followUp.count({
        where: { ...ownerFilter, scheduledAt: { lte: todayEnd }, status: { in: [FollowUpStatus.SCHEDULED, FollowUpStatus.OVERDUE] } },
      }),
      this.prisma.followUp.count({
        where: { ...ownerFilter, scheduledAt: { gt: todayEnd }, status: FollowUpStatus.SCHEDULED },
      }),
      this.prisma.followUp.count({
        where: {
          ...ownerFilter,
          OR: [
            { status: FollowUpStatus.OVERDUE },
            { status: FollowUpStatus.SCHEDULED, scheduledAt: { lt: new Date() } }
          ]
        },
      }),
      this.prisma.followUp.count({
        where: { ...ownerFilter, status: FollowUpStatus.COMPLETED, completedAt: { gte: todayStart, lte: todayEnd } },
      }),
    ]);

    return { today, later, overdue, completedToday };
  }

  /** Sales Head view: follow-up counts per counsellor (lead owner). */
  async getCounsellorBreakdown() {
    const { start: todayStart, end: todayEnd } = this.getTodayBounds();
    const now = new Date();
    const rows = await this.prisma.followUp.findMany({
      where: {
        ...liveLeads(),
        OR: [
          { status: { in: [FollowUpStatus.SCHEDULED, FollowUpStatus.OVERDUE] } },
          { status: FollowUpStatus.COMPLETED, completedAt: { gte: todayStart, lte: todayEnd } },
        ],
      },
      select: { status: true, scheduledAt: true, lead: { select: { assignedToUserId: true } } },
    });

    type Row = { userId: string | null; today: number; later: number; overdue: number; completedToday: number };
    const byOwner = new Map<string, Row>();
    for (const row of rows) {
      const ownerId = row.lead?.assignedToUserId ?? null;
      const key = ownerId ?? '__unassigned__';
      const entry = byOwner.get(key) ?? { userId: ownerId, today: 0, later: 0, overdue: 0, completedToday: 0 };
      if (row.status === FollowUpStatus.COMPLETED) {
        entry.completedToday += 1;
      } else {
        if (row.status === FollowUpStatus.OVERDUE || row.scheduledAt < now) entry.overdue += 1;
        if (row.scheduledAt > todayEnd) entry.later += 1;
        else entry.today += 1;
      }
      byOwner.set(key, entry);
    }

    const ownerIds = [...byOwner.values()].map((r) => r.userId).filter((id): id is string => !!id);
    const users = ownerIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ownerIds } },
          select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
        })
      : [];
    const nameById = new Map(
      users.map((u) => [
        u.id,
        [u.employee?.firstName, u.employee?.lastName].filter(Boolean).join(' ') || u.email,
      ]),
    );

    return [...byOwner.values()]
      .map((r) => ({
        userId: r.userId,
        name: r.userId ? nameById.get(r.userId) ?? 'Unknown' : 'Unassigned',
        today: r.today,
        later: r.later,
        overdue: r.overdue,
        completedToday: r.completedToday,
        totalOpen: r.today + r.later,
      }))
      .sort((a, b) => b.totalOpen - a.totalOpen || a.name.localeCompare(b.name));
  }
}
