import { Injectable, Logger, ConflictException } from '@nestjs/common';
import { RoundRobinDailyState, Prisma } from '@prisma/client';

import { AuditService } from '../../common/audit/audit.service';
import { encodeCursor, pageStart } from '../../common/pagination/paginate.util';
import { BUSINESS_TIMEZONE } from '../../common/time/business-time';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { LeadDistributionHistoryQueryDto } from './dto/lead-distribution-history-query.dto';

export interface RoundRobinAssignmentResult {
  userId: string | null;
  queueBefore: string[];
  queueAfter: string[];
  eligibleMemberIds: string[];
  rrSequence: number;
  rrPosition: number;
}

@Injectable()
export class RoundRobinService {
  private readonly logger = new Logger(RoundRobinService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async getOrCreateState(tx: Prisma.TransactionClient) {
    let state = await tx.roundRobinState.findUnique({ where: { id: 'singleton' } });
    if (!state) {
      state = await tx.roundRobinState.create({ data: { id: 'singleton' } });
    }
    return state;
  }

  async getCounsellor(userId: string) {
    return this.prisma.roundRobinCounsellorState.findUnique({ where: { userId } });
  }

  async performDailyReset() {
    await this.prisma.roundRobinCounsellorState.updateMany({
      data: { dailyState: 'ACTIVE' }
    });
  }

  async performHistoryCleanup() {
    const { subMonths } = require('date-fns');
    const { toZonedTime, fromZonedTime } = require('date-fns-tz');
    const tz = BUSINESS_TIMEZONE;

    const now = new Date();
    const tzNow = toZonedTime(now, tz);
    const cutoffTzDate = subMonths(tzNow, 1);
    const cutoffDate = fromZonedTime(cutoffTzDate, tz);

    const result = await this.prisma.leadDistributionEvent.deleteMany({
      where: {
        createdAt: { lt: cutoffDate }
      }
    });
    this.logger.log(`Cleaned up ${result.count} old distribution events`);
  }

  async getConfig() {
    const state = await this.prisma.roundRobinState.findUnique({ where: { id: 'singleton' } });
    const counsellors = await this.prisma.roundRobinCounsellorState.findMany({
      include: { 
        user: { 
          select: { 
            id: true, 
            email: true, 
            status: true,
            employee: { select: { firstName: true, lastName: true, department: { select: { name: true } } } },
            userRoles: { include: { role: true } }
          } 
        } 
      },
    });
    return {
      isPaused: state?.isPaused ?? false,
      lastAssignedUserId: state?.lastAssignedUserId,
      counsellors,
    };
  }

  async setPaused(isPaused: boolean, actorUserId: string) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      const state = await tx.roundRobinState.upsert({
        where: { id: 'singleton' },
        update: { isPaused },
        create: { id: 'singleton', isPaused },
      });
      await this.audit.recordInTx(tx, {
        entityType: 'RoundRobinState',
        entityId: 'singleton',
        action: isPaused ? 'ROUND_ROBIN_PAUSED' : 'ROUND_ROBIN_RESUMED',
        actorUserId,
        newValue: { isPaused },
      });
      return state;
    });
  }

  async updateCounsellor(userId: string, data: { isEligible?: boolean; dailyState?: RoundRobinDailyState }, actorUserId: string) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      // Check if trying to set INACTIVE_FULL_DAY
      if (data.dailyState === RoundRobinDailyState.INACTIVE_FULL_DAY) {
        const { startOfDay } = require('date-fns');
        const { toZonedTime, fromZonedTime } = require('date-fns-tz');
        const tz = BUSINESS_TIMEZONE;
        const nowInTz = toZonedTime(new Date(), tz);
        const startOfToday = fromZonedTime(startOfDay(nowInTz), tz);
        
        const contactedLead = await tx.leadStatusHistory.findFirst({
          where: {
            changedByUserId: userId,
            newStatus: 'CONTACTED',
            changedAt: { gte: startOfToday },
          },
        });
        if (contactedLead) {
          throw new ConflictException('Cannot set Full Day inactivity. Counsellor has already worked a Lead today.');
        }
      }

      const existing = await tx.roundRobinCounsellorState.findUnique({ where: { userId } });
      const wasEligibleAndActive = existing ? (existing.isEligible && existing.dailyState === RoundRobinDailyState.ACTIVE) : false;
      const isNowEligibleAndActive = (data.isEligible ?? (existing?.isEligible ?? true)) && (data.dailyState ?? (existing?.dailyState ?? RoundRobinDailyState.ACTIVE)) === RoundRobinDailyState.ACTIVE;

      const shouldSetReturning = !wasEligibleAndActive && isNowEligibleAndActive;

      const cs = await tx.roundRobinCounsellorState.upsert({
        where: { userId },
        update: {
          ...data,
          ...(shouldSetReturning ? { lastReturnedAt: new Date() } : {}),
        },
        create: {
          userId,
          isEligible: data.isEligible ?? true,
          dailyState: data.dailyState ?? RoundRobinDailyState.ACTIVE,
          ...(shouldSetReturning ? { lastReturnedAt: new Date() } : {}),
        },
      });

      await this.audit.recordInTx(tx, {
        entityType: 'RoundRobinCounsellorState',
        entityId: userId,
        action: 'ROUND_ROBIN_COUNSELLOR_UPDATED',
        actorUserId,
        newValue: data,
      });

      return cs;
    });
  }

  private calculateQueue(counsellors: any[], lastAssignedUserId: string | null): string[] {
    const returning = counsellors.filter(c => c.lastReturnedAt !== null);
    returning.sort((a, b) => a.lastReturnedAt!.getTime() - b.lastReturnedAt!.getTime());

    let nextIndex = 0;
    if (lastAssignedUserId) {
      const lastIndex = counsellors.findIndex(c => c.userId === lastAssignedUserId);
      if (lastIndex !== -1) {
        nextIndex = (lastIndex + 1) % counsellors.length;
      } else {
        const nextCounsellor = counsellors.find(c => c.userId > lastAssignedUserId!);
        if (nextCounsellor) {
          nextIndex = counsellors.indexOf(nextCounsellor);
        } else {
          nextIndex = 0;
        }
      }
    }

    const orderedNormal: string[] = [];
    for (let i = 0; i < counsellors.length; i++) {
       const idx = (nextIndex + i) % counsellors.length;
       const c = counsellors[idx];
       if (c.lastReturnedAt === null) {
          orderedNormal.push(c.userId);
       }
    }
    
    return [...returning.map(c => c.userId), ...orderedNormal];
  }

  /**
   * Who got which lead, newest first. Read from lead_assignment_history, which every assignment writes
   * (lead_distribution_events is never written). Without hasReadAll, only leads given to the viewer's department.
   */
  async getDistributionHistory(query: LeadDistributionHistoryQueryDto, userId: string, hasReadAll: boolean) {
    const and: Prisma.LeadAssignmentHistoryWhereInput[] = [];

    if (query.date) {
      const start = new Date(`${query.date}T00:00:00+05:30`);
      and.push({ assignedAt: { gte: start, lt: new Date(start.getTime() + 24 * 60 * 60 * 1000) } });
    }
    if (query.method) and.push({ assignmentType: query.method });
    if (query.counsellorId) and.push({ newOwnerUserId: query.counsellorId });
    if (!hasReadAll) {
      const viewer = await this.prisma.employee.findFirst({ where: { userId }, select: { departmentId: true } });
      and.push(viewer?.departmentId ? { newOwner: { employee: { departmentId: viewer.departmentId } } } : { newOwnerUserId: userId });
    }

    const limit = query.limit ?? 50;
    const person = { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } } as const;
    const where: Prisma.LeadAssignmentHistoryWhereInput = { AND: and };
    const total = query.page ? await this.prisma.leadAssignmentHistory.count({ where }) : undefined;
    const items = await this.prisma.leadAssignmentHistory.findMany({
      where,
      take: limit + 1,
      ...pageStart(query, limit),
      orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        assignedAt: true,
        assignmentType: true,
        reason: true,
        lead: { select: { id: true, businessId: true, firstName: true, lastName: true } },
        oldOwner: person,
        newOwner: person,
        assignedByUser: person,
      },
    });

    const hasNextPage = items.length > limit;
    const shown = items.slice(0, limit);
    const name = (u: { email: string; employee: { firstName: string; lastName: string } | null } | null) =>
      u ? (u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email) : null;
    return {
      data: shown.map((h) => ({
        id: h.id,
        assignedAt: h.assignedAt,
        method: h.assignmentType,
        reason: h.reason,
        lead: { id: h.lead.id, businessId: h.lead.businessId, name: `${h.lead.firstName ?? ''} ${h.lead.lastName ?? ''}`.trim() },
        from: name(h.oldOwner),
        to: name(h.newOwner),
        by: name(h.assignedByUser),
      })),
      pagination: { nextCursor: hasNextPage ? encodeCursor(shown[shown.length - 1].id) : null, hasNextPage, limit, total },
    };
  }

  async getNextAssignee(tx: Prisma.TransactionClient): Promise<RoundRobinAssignmentResult> {
    await tx.$executeRaw`SELECT * FROM round_robin_state WHERE id = 'singleton' FOR UPDATE`;
    const state = await this.getOrCreateState(tx);

    const emptyResult: RoundRobinAssignmentResult = {
      userId: null, queueBefore: [], queueAfter: [], eligibleMemberIds: [], rrSequence: 0, rrPosition: 0,
    };

    if (state.isPaused) return emptyResult;

    const counsellors = await tx.roundRobinCounsellorState.findMany({
      where: {
        isEligible: true,
        dailyState: RoundRobinDailyState.ACTIVE,
        user: { status: 'ACTIVE' },
      },
      orderBy: { userId: 'asc' },
    });

    if (counsellors.length === 0) return emptyResult;

    const queueBefore = this.calculateQueue(counsellors, state.lastAssignedUserId);
    const eligibleMemberIds = counsellors.map(c => c.userId);

    const nextUserId = queueBefore[0];
    const rrPosition = eligibleMemberIds.indexOf(nextUserId) + 1; // 1-based index in sorted eligible pool

    // Increment sequence
    const updatedState = await tx.roundRobinState.update({
      where: { id: 'singleton' },
      data: { 
        lastAssignedUserId: nextUserId,
        assignmentSequence: { increment: 1 } 
      },
    });

    const rrSequence = updatedState.assignmentSequence;

    // Determine queue after
    const counsellorsAfter = counsellors.map(c => {
      if (c.userId === nextUserId) {
        return { ...c, lastReturnedAt: null };
      }
      return c;
    });
    const queueAfter = this.calculateQueue(counsellorsAfter, nextUserId);

    // Update the counsellor state if it was a returning one
    const assignedCounsellor = counsellors.find(c => c.userId === nextUserId);
    if (assignedCounsellor && assignedCounsellor.lastReturnedAt !== null) {
      await tx.roundRobinCounsellorState.update({
        where: { userId: nextUserId },
        data: { lastReturnedAt: null },
      });
    }

    return {
      userId: nextUserId,
      queueBefore,
      queueAfter,
      eligibleMemberIds,
      rrSequence,
      rrPosition,
    };
  }
}
