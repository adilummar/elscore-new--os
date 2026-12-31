import { BadRequestException, Injectable } from '@nestjs/common';
import { Currency, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { businessMonthRange, INDIA_TIMEZONE } from '../../common/time/business-time';
import { SetSalesTargetDto } from './dto/set-target.dto';

/** The INR part of a money target. A percentage target has none. */
function rupeeTarget(dto: { targetType: string; targetValue: number; targetValueInr?: number | null }): number | null {
  const inr = dto.targetType === 'REVENUE_AED' ? Number(dto.targetValueInr ?? 0) : 0;
  if (!(Number(dto.targetValue) >= 0) || !(inr >= 0)) throw new BadRequestException('A target cannot be less than zero.');
  if (dto.targetType === 'REVENUE_AED' && Number(dto.targetValue) === 0 && inr === 0) throw new BadRequestException('Enter an AED target, an INR target, or both.');
  return inr > 0 ? inr : null;
}

type MoneyTarget = { targetType: string; targetValue: unknown; targetValueInr?: unknown };

const money = (currency: string, value: number) => `${currency} ${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/**
 * People's targets together cannot be more than the team target (owner decision 2026-12-30). AED and INR are checked
 * apart, and a currency with no team target has no limit. Percentage targets do not count.
 */
function assertWithinTeamTarget(team: MoneyTarget | null, given: MoneyTarget[], others: MoneyTarget[]) {
  if (!team || team.targetType !== 'REVENUE_AED') return;
  for (const [currency, field] of [['AED', 'targetValue'], ['INR', 'targetValueInr']] as const) {
    const limit = Number(team[field] ?? 0);
    const sum = (list: MoneyTarget[]) => list.reduce((total, t) => total + (t.targetType === 'REVENUE_AED' ? Math.round(Number(t[field] ?? 0) * 100) : 0), 0) / 100;
    const [now, already] = [sum(given), sum(others)];
    if (!(limit > 0) || Math.round((now + already) * 100) <= Math.round(limit * 100)) continue;
    const rest = already > 0 ? ` Others already have ${money(currency, already)}.` : '';
    throw new BadRequestException(`The team target is ${money(currency, limit)}.${rest} ${now > 0 ? `You can give at most ${money(currency, Math.max(0, limit - already))}, not ${money(currency, now)}.` : 'Lower their targets first.'}`);
  }
}

@Injectable()
export class SalesTargetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Get all targets for a user in a given year (for the counsellor's own history).
   */
  async getTargetsForUser(userId: string, year: number) {
    return this.prisma.salesTarget.findMany({
      where: { userId, periodYear: year },
      orderBy: { periodMonth: 'asc' },
      include: { history: { orderBy: { changedAt: 'desc' } } },
    });
  }

  /**
   * Get all counsellors' active targets for a given month (Sales Head / CEO view).
   */
  async getAllTargets(year: number, month: number) {
    return this.prisma.salesTarget.findMany({
      where: { periodYear: year, periodMonth: month },
      include: {
        user: {
          include: {
            employee: true,
          },
        },
        history: { orderBy: { changedAt: 'desc' } },
      },
    });
  }

  /**
   * Create or UPDATE a counsellor's monthly target.
   *
   * If a target already exists for this counsellor/month, the PREVIOUS configuration
   * is snapshotted into SalesTargetHistory before the update is applied.
   *
   * This preserves full history of mid-month target changes.
   */
  async setTarget(dto: SetSalesTargetDto, actorUserId: string) {
    const targetValueInr = rupeeTarget(dto);
    return this.prisma.$transaction(async (tx) => {
      if (dto.targetType === 'REVENUE_AED') {
        const person = await tx.user.findUnique({ where: { id: dto.userId }, select: { employee: { select: { departmentId: true } } } });
        const departmentId = person?.employee?.departmentId;
        if (departmentId) {
          const team = await tx.teamSalesTarget.findUnique({ where: { departmentId_periodYear_periodMonth: { departmentId, periodYear: dto.periodYear, periodMonth: dto.periodMonth } } });
          if (team) assertWithinTeamTarget(team, [dto], await this.otherTargets(tx, departmentId, dto, [dto.userId]));
        }
      }

      // Check for an existing target to snapshot
      const existing = await tx.salesTarget.findUnique({
        where: {
          userId_periodYear_periodMonth: {
            userId: dto.userId,
            periodYear: dto.periodYear,
            periodMonth: dto.periodMonth,
          },
        },
      });

      // Upsert the active target row
      const target = await tx.salesTarget.upsert({
        where: {
          userId_periodYear_periodMonth: {
            userId: dto.userId,
            periodYear: dto.periodYear,
            periodMonth: dto.periodMonth,
          },
        },
        update: {
          targetType: dto.targetType,
          targetValue: dto.targetValue,
          targetValueInr,
          setByUserId: actorUserId,
        },
        create: {
          userId: dto.userId,
          periodYear: dto.periodYear,
          periodMonth: dto.periodMonth,
          targetType: dto.targetType,
          targetValue: dto.targetValue,
          targetValueInr,
          setByUserId: actorUserId,
        },
      });

      // If an existing target was changed, snapshot the previous values into history
      if (existing) {
        const typeChanged = existing.targetType !== dto.targetType;
        const valueChanged = Number(existing.targetValue) !== dto.targetValue || Number(existing.targetValueInr ?? 0) !== (targetValueInr ?? 0);

        if (typeChanged || valueChanged) {
          await tx.salesTargetHistory.create({
            data: {
              salesTargetId: target.id,
              userId: dto.userId,
              periodMonth: dto.periodMonth,
              periodYear: dto.periodYear,
              previousType: existing.targetType,
              previousValue: existing.targetValue,
              newType: dto.targetType,
              newValue: dto.targetValue,
              previousValueInr: existing.targetValueInr,
              newValueInr: targetValueInr,
              changedByUserId: actorUserId,
            },
          });
        }
      }

      // Record audit event
      await this.audit.recordInTx(tx, {
        entityType: 'SalesTarget',
        entityId: target.id,
        action: existing ? 'SALES_TARGET_UPDATED' : 'SALES_TARGET_CREATED',
        actorUserId,
        oldValue: existing
          ? { targetType: existing.targetType, targetValue: String(existing.targetValue), targetValueInr: existing.targetValueInr ? String(existing.targetValueInr) : null }
          : undefined,
        newValue: { targetType: dto.targetType, targetValue: String(dto.targetValue), targetValueInr: targetValueInr ? String(targetValueInr) : null },
        metadata: { counsellorUserId: dto.userId, period: `${dto.periodYear}-${dto.periodMonth}` },
      });

      return target;
    });
  }

  /**
   * Calculate achievement for a counsellor in a given month.
   *
   * CONVERSION_PERCENTAGE:
   *   Numerator:   Leads WHERE current assignedToUserId = userId
   *                AND a LeadStatusHistory row exists WITH newStatus='ENROLLED' or 'PAID'
   *                (enrolling needs a verified payment, and nothing sets PAID any more)
   *                AND that transition changedAt is within [start, end).
   *   Denominator: Leads WHERE a LeadAssignmentHistory row exists WITH newOwnerUserId = userId
   *                AND that assignment assignedAt is within [start, end).
   *   Credit:      Follows current Lead.assignedToUserId at the time the PAID transition occurs
   *                (i.e., we look up who owns the lead when the status-history PAID row is created).
   *
   * REVENUE_AED:
   *   SUM(amount) from TargetCreditLedger WHERE salesOwnerId = userId AND timestamp in month.
   *   This is already the source of truth per existing Finance backend rules.
   *   A money target has an AED part and an INR part. Each counts only payments in its own currency.
   */
  async getProgress(userId: string, month: number, year: number) {
    const target = await this.prisma.salesTarget.findUnique({
      where: {
        userId_periodYear_periodMonth: { userId, periodYear: year, periodMonth: month },
      },
      include: { history: { orderBy: { changedAt: 'desc' } } },
    });

    if (!target) return { target: null, progress: 0, actual: 0, required: 0, denominatorCount: 0, inr: null };

    const { from: start, to: end } = businessMonthRange(year, month, INDIA_TIMEZONE);

    if (target.targetType === 'REVENUE_AED') {
      const credit = { salesOwnerId: userId, timestamp: { gte: start, lt: end } };
      const actual = await this.credited(credit, Currency.AED);
      const targetInr = Number(target.targetValueInr ?? 0);
      const actualInr = targetInr > 0 ? await this.credited(credit, Currency.INR) : 0;
      const targetVal = Number(target.targetValue);
      return {
        target,
        actual,
        progress: targetVal > 0 ? actual / targetVal : 0,
        required: targetVal,
        denominatorCount: null,
        inr: targetInr > 0 ? { target: targetInr, actual: actualInr, progress: actualInr / targetInr } : null,
      };
    } else {
      // CONVERSION_PERCENTAGE
      //
      // Denominator: ALL leads that were ASSIGNED to this counsellor during this calendar month.
      // We use LeadAssignmentHistory where newOwnerUserId = userId AND assignedAt in [start, end).
      const denominatorRows = await this.prisma.leadAssignmentHistory.findMany({
        where: {
          newOwnerUserId: userId,
          assignedAt: { gte: start, lt: end },
        },
        select: { leadId: true },
        distinct: ['leadId'],
      });
      const denominatorCount = denominatorRows.length;
      const denominatorLeadIds = denominatorRows.map((r) => r.leadId);

      // Numerator: Leads where an ENROLLED or PAID status transition occurred in [start, end)
      // AND the lead was owned by this counsellor at the time (current assignedToUserId is our proxy,
      // since the business rule says credit follows current owner when lead reaches PAID).
      // We join LeadStatusHistory (newStatus=ENROLLED or PAID, changedAt in range) with Lead (assignedToUserId = userId).
      const paidTransitions = await this.prisma.leadStatusHistory.findMany({
        where: {
          newStatus: { in: ['ENROLLED', 'PAID'] },
          changedAt: { gte: start, lt: end },
          lead: {
            assignedToUserId: userId,
          },
        },
        select: { leadId: true },
        distinct: ['leadId'],
      });
      const numeratorCount = paidTransitions.length;

      const targetPct = Number(target.targetValue); // e.g. 20 means 20%
      const actualPct = denominatorCount > 0 ? (numeratorCount / denominatorCount) * 100 : 0;
      const required = denominatorCount > 0 ? Math.ceil((targetPct / 100) * denominatorCount) : 0;

      return {
        target,
        actual: actualPct,          // achieved % (e.g. 15.5)
        progress: targetPct > 0 ? actualPct / targetPct : 0, // ratio 0-N (e.g. 0.775)
        required,                    // how many PAID leads needed (e.g. 8 out of 40)
        numeratorCount,              // how many PAID leads achieved
        denominatorCount,            // total assigned leads this month
        inr: null,
      };
    }
  }

  /** Verified money credited to Sales in one currency. */
  private async credited(where: Prisma.TargetCreditLedgerWhereInput, currency: Currency): Promise<number> {
    const ledger = await this.prisma.targetCreditLedger.aggregate({ _sum: { amount: true }, where: { ...where, currency } });
    return Number(ledger._sum?.amount || 0);
  }

  /** Targets already saved this month for the other people in the department. */
  private otherTargets(db: Prisma.TransactionClient, departmentId: string, period: { periodYear: number; periodMonth: number }, exceptUserIds: string[]) {
    return db.salesTarget.findMany({
      where: { periodYear: period.periodYear, periodMonth: period.periodMonth, userId: { notIn: exceptUserIds }, user: { employee: { departmentId } } },
      select: { targetType: true, targetValue: true, targetValueInr: true },
    });
  }

  /**
   * Set Team Target for a given month and department
   */
  async setTeamTarget(dto: any, actorUserId: string) {
    const targetValueInr = rupeeTarget(dto);
    assertWithinTeamTarget(dto, [], await this.otherTargets(this.prisma, dto.departmentId, dto, []));
    return this.prisma.teamSalesTarget.upsert({
      where: {
        departmentId_periodYear_periodMonth: {
          departmentId: dto.departmentId,
          periodYear: dto.periodYear,
          periodMonth: dto.periodMonth,
        },
      },
      update: {
        targetType: dto.targetType,
        targetValue: dto.targetValue,
        targetValueInr,
        setByUserId: actorUserId,
      },
      create: {
        departmentId: dto.departmentId,
        periodMonth: dto.periodMonth,
        periodYear: dto.periodYear,
        targetType: dto.targetType,
        targetValue: dto.targetValue,
        targetValueInr,
        setByUserId: actorUserId,
      },
    });
  }

  /**
   * Get Team Target and calculate the unallocated remainder (Lead's responsibility)
   */
  async getTeamTarget(departmentId: string, year: number, month: number) {
    const teamTarget = await this.prisma.teamSalesTarget.findUnique({
      where: {
        departmentId_periodYear_periodMonth: {
          departmentId,
          periodYear: year,
          periodMonth: month,
        },
      },
    });

    const individualTargets = await this.prisma.salesTarget.findMany({
      where: {
        periodYear: year,
        periodMonth: month,
        user: { employee: { departmentId } },
      },
    });

    let totalAllocated = 0;
    let totalAllocatedInr = 0;
    individualTargets.forEach(t => {
      if (t.targetType === 'REVENUE_AED') {
        totalAllocated += Number(t.targetValue);
        totalAllocatedInr += Number(t.targetValueInr ?? 0);
      }
    });

    const targetValue = teamTarget ? Number(teamTarget.targetValue) : 0;
    const unallocated = Math.max(0, targetValue - totalAllocated);

    const { from: start, to: end } = businessMonthRange(year, month, INDIA_TIMEZONE);

    const credit = { salesOwner: { employee: { departmentId } }, timestamp: { gte: start, lt: end } };
    const teamActual = await this.credited(credit, Currency.AED);
    const targetInr = Number(teamTarget?.targetValueInr ?? 0);
    const actualInr = targetInr > 0 ? await this.credited(credit, Currency.INR) : 0;
    const teamProgress = targetValue > 0 ? (teamActual / targetValue) * 100 : 0;

    return {
      teamTarget,
      totalAllocated,
      unallocated,
      teamActual,
      teamProgress,
      inr: targetInr > 0
        ? { target: targetInr, actual: actualInr, allocated: totalAllocatedInr, unallocated: Math.max(0, targetInr - totalAllocatedInr), progress: (actualInr / targetInr) * 100 }
        : null,
    };
  }

  /**
   * Set Team Target and individual allocations in a single batch
   */
  async setTeamBundle(dto: any, actorUserId: string) {
    const targetValueInr = rupeeTarget(dto);
    return this.prisma.$transaction(async (tx) => {
      const allocations: any[] = Array.isArray(dto.allocations) ? dto.allocations : [];
      assertWithinTeamTarget(dto, allocations, await this.otherTargets(tx, dto.departmentId, dto, allocations.map((a) => a.userId)));

      // 1. Set the overall team target
      const teamTarget = await tx.teamSalesTarget.upsert({
        where: {
          departmentId_periodYear_periodMonth: {
            departmentId: dto.departmentId,
            periodYear: dto.periodYear,
            periodMonth: dto.periodMonth,
          },
        },
        update: {
          targetType: dto.targetType,
          targetValue: dto.targetValue,
          targetValueInr,
          setByUserId: actorUserId,
        },
        create: {
          departmentId: dto.departmentId,
          periodMonth: dto.periodMonth,
          periodYear: dto.periodYear,
          targetType: dto.targetType,
          targetValue: dto.targetValue,
          targetValueInr,
          setByUserId: actorUserId,
        },
      });

      // 2. Process individual allocations
      if (dto.allocations && Array.isArray(dto.allocations)) {
        for (const alloc of dto.allocations) {
          const allocInr = rupeeTarget(alloc);
          const existing = await tx.salesTarget.findUnique({
            where: {
              userId_periodYear_periodMonth: {
                userId: alloc.userId,
                periodYear: dto.periodYear,
                periodMonth: dto.periodMonth,
              },
            },
          });

          if (existing) {
            await tx.salesTargetHistory.create({
              data: {
                salesTargetId: existing.id,
                userId: existing.userId,
                periodMonth: existing.periodMonth,
                periodYear: existing.periodYear,
                previousType: existing.targetType,
                previousValue: existing.targetValue,
                newType: alloc.targetType,
                newValue: alloc.targetValue,
                previousValueInr: existing.targetValueInr,
                newValueInr: allocInr,
                changedByUserId: actorUserId,
              },
            });

            await tx.salesTarget.update({
              where: { id: existing.id },
              data: {
                targetType: alloc.targetType,
                targetValue: alloc.targetValue,
                targetValueInr: allocInr,
                setByUserId: actorUserId,
              },
            });
          } else {
            await tx.salesTarget.create({
              data: {
                userId: alloc.userId,
                periodMonth: dto.periodMonth,
                periodYear: dto.periodYear,
                targetType: alloc.targetType,
                targetValue: alloc.targetValue,
                targetValueInr: allocInr,
                setByUserId: actorUserId,
              },
            });
          }
        }
      }
      return teamTarget;
    });
  }

  async deleteTarget(id: string) {
    return this.prisma.salesTarget.delete({
      where: { id },
    });
  }

  async deleteTeamTarget(departmentId: string, year: number, month: number) {
    return this.prisma.teamSalesTarget.deleteMany({
      where: {
        departmentId,
        periodYear: year,
        periodMonth: month,
      },
    });
  }
}
