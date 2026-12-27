import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Currency,
  ExpenseCategory,
  ExpenseDepartment,
  ExpenseSource,
  PayrollPaymentStatus,
  PayrollRunStatus,
  Prisma,
  SessionCancellationReason,
  TutorClassRecordStatus,
} from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';

import { AuditService } from '../../common/audit/audit.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';
import { isValidCalendarDate } from '../../common/utils/calendar-date.util';
import { ExpenseService } from '../finance/expenses/expense.service';

import { CreateTutorPayableRunDto } from './dto/create-tutor-payable-run.dto';
import { RecordPaymentDto } from './dto/record-payment.dto';
import { EXPENSE_SELECT, financeExpenseStatus, payableExpenseReference } from './payroll-finance';
import { TUTOR_PAY_CURRENCY } from '../../common/tutor-pay/tutor-class-rate';

export const PAY_IN_FINANCE_MESSAGE =
  'This tutor pay was sent to Finance as an expense when the run was finalized. Finance checks it and pays it from a cash or bank account in Finance → Money out, so the money reaches the books.';

@Injectable()
export class TutorPayableService {
  private readonly timezone: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly idGenerator: IdGeneratorService,
    private readonly configService: ConfigService,
    private readonly expenses: ExpenseService,
  ) {
    this.timezone = this.configService.get<string>('crm.businessTimezone') || 'Asia/Dubai';
  }

  /**
   * Create a new draft tutor payable run for a specified period.
   * Finds verified, payroll-ready tutor class records and pays each one at the rate saved on it (the same rate
   * Finance's tutor statements use). Classes without a rate are left out and counted, for HR to fix.
   */
  async createDraftRun(dto: CreateTutorPayableRunDto, actorUserId: string) {
    if (!isValidCalendarDate(dto.periodStart) || !isValidCalendarDate(dto.periodEnd)) {
      throw new BadRequestException('periodStart and periodEnd must be valid calendar dates (YYYY-MM-DD)');
    }

    if (dto.periodStart > dto.periodEnd) {
      throw new BadRequestException('periodStart must be on or before periodEnd');
    }

    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      // 1. Transactional domain-level advisory lock serializing all tutor payable run mutations
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tutor-payable-run-mutation-lock'))`;

      // 2. Reject if an overlapping run already exists (unless cancelled)
      const existingRun = await tx.tutorPayableRun.findFirst({
        where: {
          status: { not: PayrollRunStatus.CANCELLED },
          periodStart: { lte: dto.periodEnd },
          periodEnd: { gte: dto.periodStart },
        },
      });

      if (existingRun) {
        if (existingRun.status === PayrollRunStatus.FINALIZED) {
          throw new ConflictException(
            `A finalized tutor payable run already overlaps period ${dto.periodStart} to ${dto.periodEnd}: [${existingRun.periodStart} to ${existingRun.periodEnd}] (${existingRun.businessId})`,
          );
        }
        throw new ConflictException(
          `A draft tutor payable run already overlaps period ${dto.periodStart} to ${dto.periodEnd}: [${existingRun.periodStart} to ${existingRun.periodEnd}] (${existingRun.businessId})`,
        );
      }

      // 3. Convert period bounds to UTC based on business timezone
      const startUtc = fromZonedTime(`${dto.periodStart} 00:00:00`, this.timezone);
      const endUtc = fromZonedTime(`${dto.periodEnd} 23:59:59.999`, this.timezone);

      // A class left out of a finalized run (it had no rate, or was verified late) falls in a period that can never be run
      // again, so it is carried into this run.
      const finalizedRuns = await tx.tutorPayableRun.findMany({
        where: { status: PayrollRunStatus.FINALIZED, periodEnd: { lt: dto.periodStart } },
        select: { periodStart: true, periodEnd: true },
      });
      const periods = [
        { scheduledStart: { gte: startUtc, lte: endUtc } },
        ...finalizedRuns.map((r) => ({
          scheduledStart: {
            gte: fromZonedTime(`${r.periodStart} 00:00:00`, this.timezone),
            lte: fromZonedTime(`${r.periodEnd} 23:59:59.999`, this.timezone),
          },
        })),
      ];

      // 4. Query eligible verified class records
      // Must be status=VERIFIED, isPayrollReady=true, cancellation=NOT_CANCELLED,
      // scheduledStart in range, and NOT already included in an active DRAFT or FINALIZED payable run
      const classRecords = await tx.tutorClassRecord.findMany({
        where: {
          status: TutorClassRecordStatus.VERIFIED,
          isPayrollReady: true,
          cancellation: SessionCancellationReason.NOT_CANCELLED,
          OR: periods,
          payableItems: {
            none: {
              payableRun: {
                status: { in: [PayrollRunStatus.DRAFT, PayrollRunStatus.FINALIZED] },
              },
            },
          },
          // A class already on a live Finance tutor payment statement is paid there, never here as well.
          paymentLines: { none: { active: true } },
        },
        include: {
          tutor: {
            select: {
              id: true,
              email: true,
              employee: {
                select: {
                  id: true,
                  businessId: true,
                  firstName: true,
                  lastName: true,
                  tutorProfile: {
                    select: {
                      id: true,
                      rates: {
                        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
                      },
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: { scheduledStart: 'asc' },
      });

      if (classRecords.length === 0) {
        throw new BadRequestException(
          `No eligible verified class records found for period ${dto.periodStart} to ${dto.periodEnd}`,
        );
      }

      const priced = classRecords.filter((r) => r.appliedRate && r.appliedRate.gt(0));
      const classesWithoutRate = classRecords.length - priced.length;
      if (priced.length === 0) {
        throw new BadRequestException(
          `None of the ${classRecords.length} verified classes in this period has a rate. Fix them in Tutor Management → Classes without a rate, then generate again.`,
        );
      }

      // 5. Build items from the rate saved on each class
      const itemsToCreate: Array<{
        tutorId: string;
        tutorProfileId: string;
        classRecordId: string;
        tutorRateId: string | null;
        classDate: Date;
        workedMinutes: number;
        hourlyRate: Prisma.Decimal;
        currency: string;
        amount: Prisma.Decimal;
      }> = [];

      let totalAmount = new Prisma.Decimal(0);
      let totalMinutes = 0;
      const distinctTutors = new Set<string>();

      for (const record of priced) {
        const emp = record.tutor?.employee;
        const profile = emp?.tutorProfile;

        if (!profile) {
          throw new BadRequestException(
            `Tutor profile not found for tutor user ID ${record.tutorId} (Class record: ${record.businessId})`,
          );
        }

        const hourlyRate = record.appliedRate as Prisma.Decimal;
        const currency = record.currency || TUTOR_PAY_CURRENCY;
        // A class priced from the older tutor rate keeps its link to that rate.
        const tutorRate = record.rateSlabId
          ? undefined
          : profile.rates.find(
              (r) =>
                r.effectiveFrom <= record.scheduledStart &&
                (!r.effectiveTo || r.effectiveTo > record.scheduledStart) &&
                hourlyRate.equals(r.hourlyRate),
            );

        // Calculate hours worked and amount
        const workedMinutes =
          record.workedMinutes != null && record.workedMinutes > 0
            ? record.workedMinutes
            : Math.max(0, Math.round((record.scheduledEnd.getTime() - record.scheduledStart.getTime()) / 60000));

        const hours = workedMinutes / 60;
        const rateNumber = Number(hourlyRate);
        const amountNum = Math.round(hours * rateNumber * 100) / 100;
        const amount = new Prisma.Decimal(amountNum.toFixed(2));

        totalAmount = totalAmount.add(amount);
        totalMinutes += workedMinutes;
        distinctTutors.add(record.tutorId);

        itemsToCreate.push({
          tutorId: record.tutorId,
          tutorProfileId: profile.id,
          classRecordId: record.id,
          tutorRateId: tutorRate?.id ?? null,
          classDate: record.scheduledStart,
          workedMinutes,
          hourlyRate,
          currency,
          amount,
        });
      }

      const totalHours = new Prisma.Decimal((totalMinutes / 60).toFixed(2));

      // 6. Generate business ID and persist
      const businessId = await this.idGenerator.nextIdInTx(tx, 'TPR');

      const payableRun = await tx.tutorPayableRun.create({
        data: {
          businessId,
          periodStart: dto.periodStart,
          periodEnd: dto.periodEnd,
          currency: TUTOR_PAY_CURRENCY,
          status: PayrollRunStatus.DRAFT,
          totalAmount,
          totalHours,
          classCount: itemsToCreate.length,
          tutorCount: distinctTutors.size,
          notes: dto.notes?.trim() || null,
          createdByUserId: actorUserId,
          items: {
            create: itemsToCreate.map((item) => ({
              tutorId: item.tutorId,
              tutorProfileId: item.tutorProfileId,
              classRecordId: item.classRecordId,
              tutorRateId: item.tutorRateId,
              classDate: item.classDate,
              workedMinutes: item.workedMinutes,
              hourlyRate: item.hourlyRate,
              currency: item.currency,
              amount: item.amount,
              paymentStatus: PayrollPaymentStatus.UNPAID,
            })),
          },
        },
        include: {
          items: {
            include: {
              classRecord: {
                select: {
                  id: true,
                  businessId: true,
                  scheduledStart: true,
                  scheduledEnd: true,
                  workedMinutes: true,
                },
              },
            },
          },
        },
      });

      // 7. Audit logging
      await this.audit.recordInTx(tx, {
        action: 'tutor.payable.create',
        entityType: 'tutor_payable_run',
        entityId: payableRun.id,
        actorUserId,
        metadata: {
          businessId: payableRun.businessId,
          periodStart: dto.periodStart,
          periodEnd: dto.periodEnd,
          classCount: payableRun.classCount,
          tutorCount: payableRun.tutorCount,
          totalAmount: payableRun.totalAmount.toString(),
          totalHours: payableRun.totalHours.toString(),
          classesWithoutRate,
        },
      });

      return { ...payableRun, classesWithoutRate };
    });
  }

  /**
   * List tutor payable runs.
   */
  async getRuns(status?: PayrollRunStatus) {
    const runs = await this.prisma.tutorPayableRun.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
        finalizedBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
      },
    });
    const sums = runs.length
      ? await this.prisma.tutorPayableItem.groupBy({
          by: ['payableRunId', 'currency'],
          where: { payableRunId: { in: runs.map((r) => r.id) } },
          _sum: { amount: true },
        })
      : [];
    // New pay is in INR. Older items can be in AED, and the two are never added together.
    return runs.map((r) => ({
      ...r,
      totals: sums
        .filter((s) => s.payableRunId === r.id)
        .map((s) => ({ currency: s.currency, amount: (s._sum.amount ?? new Prisma.Decimal(0)).toFixed(2) }))
        .sort((a, b) => a.currency.localeCompare(b.currency)),
    }));
  }

  /**
   * Get tutor payable run by ID with itemized entries.
   */
  async getRunById(id: string) {
    const run = await this.prisma.tutorPayableRun.findUnique({
      where: { id },
      include: {
        createdBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
        finalizedBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
        items: {
          orderBy: { classDate: 'asc' },
          include: {
            tutor: {
              select: {
                id: true,
                email: true,
                employee: {
                  select: {
                    id: true,
                    businessId: true,
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
            classRecord: {
              select: {
                id: true,
                businessId: true,
                scheduledStart: true,
                scheduledEnd: true,
                workedMinutes: true,
                status: true,
              },
            },
            tutorRate: {
              select: {
                id: true,
                hourlyRate: true,
                currency: true,
                effectiveFrom: true,
                effectiveTo: true,
              },
            },
            paidBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
            expense: { select: EXPENSE_SELECT },
          },
        },
      },
    });

    if (!run) {
      throw new NotFoundException(`Tutor payable run with ID ${id} not found`);
    }

    // For items sent to Finance, the payment status comes from the Finance expense (what was actually paid), never typed here.
    const totals = new Map<string, Prisma.Decimal>();
    for (const i of run.items) totals.set(i.currency, (totals.get(i.currency) ?? new Prisma.Decimal(0)).add(i.amount));
    return {
      ...run,
      totals: [...totals].map(([currency, amount]) => ({ currency, amount: amount.toFixed(2) })).sort((a, b) => a.currency.localeCompare(b.currency)),
      items: run.items.map((item) => {
        if (!item.expense) return { ...item, finance: null };
        const finance = financeExpenseStatus(item.expense);
        return { ...item, paymentStatus: finance.paymentStatus, finance };
      }),
    };
  }

  /**
   * Finalize a tutor payable run.
   * Locks the run and its constituent class records permanently.
   */
  async finalizeRun(id: string, actorUserId: string) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      // 1. Transactional domain-level advisory lock serializing all tutor payable run mutations
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tutor-payable-run-mutation-lock'))`;

      const run = await tx.tutorPayableRun.findUnique({
        where: { id },
        include: {
          items: {
            select: {
              id: true,
              classRecordId: true,
              tutorId: true,
              currency: true,
              amount: true,
              tutor: { select: { email: true, employee: { select: { firstName: true, lastName: true } } } },
            },
          },
        },
      });

      if (!run) {
        throw new NotFoundException(`Tutor payable run with ID ${id} not found`);
      }

      if (run.status === PayrollRunStatus.FINALIZED) {
        throw new BadRequestException('Tutor payable run is already finalized');
      }

      if (run.status === PayrollRunStatus.CANCELLED) {
        throw new BadRequestException('Cannot finalize a cancelled tutor payable run');
      }

      // 2. Reject finalization if any other finalized run overlaps this period
      const overlappingFinalized = await tx.tutorPayableRun.findFirst({
        where: {
          id: { not: id },
          status: PayrollRunStatus.FINALIZED,
          periodStart: { lte: run.periodEnd },
          periodEnd: { gte: run.periodStart },
        },
      });

      if (overlappingFinalized) {
        throw new ConflictException(
          `Cannot finalize run: an overlapping tutor payable run is already finalized: [${overlappingFinalized.periodStart} to ${overlappingFinalized.periodEnd}] (${overlappingFinalized.businessId})`,
        );
      }

      // 3. Atomically verify that none of this run's class records have already been finalized in another run
      const classRecordIds = run.items.map((item) => item.classRecordId);
      if (classRecordIds.length > 0) {
        const conflictingItem = await tx.tutorPayableItem.findFirst({
          where: {
            classRecordId: { in: classRecordIds },
            payableRunId: { not: id },
            payableRun: {
              status: PayrollRunStatus.FINALIZED,
            },
          },
          include: {
            payableRun: {
              select: { businessId: true },
            },
            classRecord: {
              select: { businessId: true },
            },
          },
        });

        if (conflictingItem) {
          throw new ConflictException(
            `Cannot finalize run: class record ${conflictingItem.classRecord.businessId} has already been finalized in tutor payable run ${conflictingItem.payableRun.businessId}`,
          );
        }

        // 4. A class may also have been taken by Finance (Tutor Payments) after this draft was made. It is paid only once.
        const onFinanceStatement = await tx.tutorPaymentLine.findFirst({
          where: { classRecordId: { in: classRecordIds }, active: true },
          include: { statement: { select: { businessId: true } }, classRecord: { select: { businessId: true } } },
        });
        if (onFinanceStatement) {
          throw new ConflictException(
            `Cannot finalize run: class record ${onFinanceStatement.classRecord.businessId} is already on Finance tutor payment statement ${onFinanceStatement.statement.businessId}. Cancel this run and create it again to leave that class out.`,
          );
        }
      }

      const finalized = await tx.tutorPayableRun.update({
        where: { id },
        data: {
          status: PayrollRunStatus.FINALIZED,
          finalizedByUserId: actorUserId,
          finalizedAt: new Date(),
        },
        include: {
          items: true,
        },
      });

      const expenseNumbers = await this.sendToFinance(tx, run, actorUserId);

      await this.audit.recordInTx(tx, {
        action: 'tutor.payable.finalize',
        entityType: 'tutor_payable_run',
        entityId: id,
        actorUserId,
        metadata: {
          businessId: finalized.businessId,
          totalAmount: finalized.totalAmount.toString(),
          totalHours: finalized.totalHours.toString(),
          classCount: finalized.classCount,
          tutorCount: finalized.tutorCount,
          expenses: expenseNumbers,
        },
      });

      return finalized;
    });
  }

  /**
   * One Finance expense per tutor and currency for a finalized run. It arrives waiting for Finance to check it
   * (Finance reviews tutor pay, client document Module 7); Finance then pays it from a cash or bank account, which
   * posts to the ledger. The same run and tutor never create a second expense (idempotent source reference).
   */
  private async sendToFinance(
    tx: PrismaTxClient,
    run: {
      id: string;
      businessId: string;
      periodStart: string;
      periodEnd: string;
      items: Array<{
        id: string;
        tutorId: string;
        currency: string;
        amount: Prisma.Decimal;
        tutor: { email: string; employee: { firstName: string; lastName: string } | null } | null;
      }>;
    },
    actorUserId: string,
  ): Promise<string[]> {
    const groups = new Map<string, { tutorId: string; currency: Currency; name: string; amount: Prisma.Decimal; itemIds: string[] }>();
    for (const item of run.items) {
      if (item.currency !== Currency.AED && item.currency !== Currency.INR) {
        throw new BadRequestException(`Finance pays in AED or INR only; a class in this run is in ${item.currency}. Fix the tutor's rate, then make the run again.`);
      }
      const key = `${item.tutorId}|${item.currency}`;
      const name = [item.tutor?.employee?.firstName, item.tutor?.employee?.lastName].filter(Boolean).join(' ') || item.tutor?.email || 'Tutor';
      const group = groups.get(key) ?? { tutorId: item.tutorId, currency: item.currency, name, amount: new Prisma.Decimal(0), itemIds: [] };
      group.amount = group.amount.add(item.amount);
      group.itemIds.push(item.id);
      groups.set(key, group);
    }

    const numbers: string[] = [];
    for (const group of groups.values()) {
      if (group.amount.lte(0)) continue;
      const expense = await this.expenses.receiveFromModule(
        {
          sourceModule: ExpenseSource.HR,
          sourceReference: payableExpenseReference(run.id, group.tutorId, group.currency),
          expenseDate: new Date(),
          department: ExpenseDepartment.ACADEMICS,
          category: ExpenseCategory.TUTOR_PAYMENTS,
          description: `Tutor pay ${run.periodStart} to ${run.periodEnd}: ${group.name} (${run.businessId}, ${group.itemIds.length} class${group.itemIds.length === 1 ? '' : 'es'})`,
          payeeName: group.name,
          amount: group.amount,
          currency: group.currency,
          actorUserId,
        },
        tx,
      );
      await tx.tutorPayableItem.updateMany({ where: { id: { in: group.itemIds } }, data: { expenseId: expense.id } });
      numbers.push(expense.businessId);
    }
    return numbers;
  }

  /**
   * Cancel a draft tutor payable run.
   */
  async cancelDraftRun(id: string, actorUserId: string) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tutor-payable-run-mutation-lock'))`;

      const run = await tx.tutorPayableRun.findUnique({
        where: { id },
      });

      if (!run) {
        throw new NotFoundException(`Tutor payable run with ID ${id} not found`);
      }

      if (run.status === PayrollRunStatus.FINALIZED) {
        throw new BadRequestException('Finalized tutor payable runs cannot be cancelled');
      }

      if (run.status === PayrollRunStatus.CANCELLED) {
        throw new BadRequestException('Tutor payable run is already cancelled');
      }

      const cancelled = await tx.tutorPayableRun.update({
        where: { id },
        data: { status: PayrollRunStatus.CANCELLED },
      });

      await this.audit.recordInTx(tx, {
        action: 'tutor.payable.cancel',
        entityType: 'tutor_payable_run',
        entityId: id,
        actorUserId,
        metadata: {
          businessId: run.businessId,
        },
      });

      return cancelled;
    });
  }

  /**
   * Record payment confirmation for a specific tutor payable item.
   * Can ONLY be performed on items belonging to a FINALIZED payable run.
   * Only for runs finalized before tutor pay went to Finance: an item with a Finance expense is paid in Finance.
   */
  async recordItemPayment(itemId: string, dto: RecordPaymentDto, actorUserId: string) {
    return this.prisma.$transaction(async (tx: PrismaTxClient) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tutor-payable-item-' || ${itemId}))`;

      const item = await tx.tutorPayableItem.findUnique({
        where: { id: itemId },
        include: {
          payableRun: true,
          tutor: {
            select: {
              id: true,
              email: true,
              employee: { select: { firstName: true, lastName: true, businessId: true } },
            },
          },
        },
      });

      if (!item) {
        throw new NotFoundException(`Tutor payable item with ID ${itemId} not found`);
      }

      if (item.payableRun.status !== PayrollRunStatus.FINALIZED) {
        throw new BadRequestException(
          'Cannot record payment for an unfinalized tutor payable run. The run must be finalized first.',
        );
      }

      if (item.expenseId) {
        throw new BadRequestException(PAY_IN_FINANCE_MESSAGE);
      }

      if (item.paymentStatus === PayrollPaymentStatus.PAID) {
        throw new BadRequestException('Payment has already been recorded for this item');
      }

      const updatedItem = await tx.tutorPayableItem.update({
        where: { id: itemId },
        data: {
          paymentStatus: PayrollPaymentStatus.PAID,
          paidAt: new Date(),
          paidByUserId: actorUserId,
          paymentReference: dto.paymentReference?.trim() || null,
          paymentNotes: dto.paymentNotes?.trim() || null,
        },
        include: {
          tutor: {
            select: {
              id: true,
              email: true,
              employee: { select: { firstName: true, lastName: true, businessId: true } },
            },
          },
          paidBy: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
        },
      });

      await this.audit.recordInTx(tx, {
        action: 'tutor.payable.payment.record',
        entityType: 'tutor_payable_item',
        entityId: itemId,
        actorUserId,
        metadata: {
          payableRunId: item.payableRunId,
          payableBusinessId: item.payableRun.businessId,
          tutorId: item.tutorId,
          amount: item.amount.toString(),
          paymentReference: dto.paymentReference,
        },
      });

      return updatedItem;
    });
  }
}
