import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BillType, Currency, HoursBalanceState, InvoiceStatus, Prisma, UnbilledStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';
import { paymentStatusOf } from '../income/income.util';

import { DirectoryService } from './directory.service';
import { CreateHourExceptionDto, ListStudentAccountsQueryDto } from './dto/receivables.dto';

export type AdditionalBillStatus = 'NOT_REQUIRED' | 'BILL_MISSING' | 'BILL_CREATED' | 'EXCEPTION_APPROVED';

export interface HoursSummary {
  purchased: Prisma.Decimal;
  consumed: Prisma.Decimal;
  remaining: Prisma.Decimal;
  state: HoursBalanceState;
  exceptionHours: Prisma.Decimal;
  /** Hours consumed beyond purchased that no bill and no exception covers. */
  uncovered: Prisma.Decimal;
  additionalBill: AdditionalBillStatus;
}

const ZERO = new Prisma.Decimal(0);
const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * Pure rules, kept apart from the database so they can be tested on their own.
 * An extra-hours bill adds its hours to what was bought, so once it is made the excess is gone; the
 * student then shows "Bill created" (unless they have gone over again, which is "Bill missing" once more).
 */
export function summariseHours(purchased: Prisma.Decimal, consumed: Prisma.Decimal, exceptionHours: Prisma.Decimal, hasAdditionalBill = false): HoursSummary {
  const remaining = purchased.sub(consumed);
  const state = remaining.gt(0) ? HoursBalanceState.POSITIVE : remaining.eq(0) ? HoursBalanceState.ZERO : HoursBalanceState.NEGATIVE;
  const excess = remaining.lt(0) ? remaining.neg() : ZERO;
  const uncovered = Prisma.Decimal.max(excess.sub(exceptionHours), ZERO);
  const additionalBill: AdditionalBillStatus = uncovered.gt(0)
    ? 'BILL_MISSING'
    : hasAdditionalBill
      ? 'BILL_CREATED'
      : excess.gt(0)
        ? 'EXCEPTION_APPROVED'
        : 'NOT_REQUIRED';
  // Nothing bought and nothing taught is not a zero-hour alert; it is just a student with no hours yet.
  const effectiveState = purchased.eq(0) && consumed.eq(0) ? HoursBalanceState.POSITIVE : state;
  return { purchased, consumed, remaining, state: effectiveState, exceptionHours, uncovered, additionalBill };
}

const ALERT_RECEIVE = 'finance.hours-alert.receive';
const READ_ALL = 'finance.student-account.read';
/** A Mentor sees the accounts of the students assigned to them (client document Module 5). */
const READ_OWN = 'finance.student-account.read.own';

/** The student's current Mentor, while the activation is live. */
const MENTOR_OF = (userId: string): Prisma.StudentWhereInput => ({
  mentoringActivation: { currentMentorUserId: userId, status: { not: 'CANCELLED' } },
});

/**
 * Student Accounts: one student's bills, verified payments, and hours. It creates nothing of its own
 * except hour exceptions. Hours bought come from bills; hours used come from VERIFIED class records
 * where the student was present or late.
 */
@Injectable()
export class StudentAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly directory: DirectoryService,
    private readonly rbac: RbacService,
  ) {}

  /** Finance and Academics see every student; a Mentor only the students assigned to them. */
  private async scopeFor(userId: string): Promise<Prisma.StudentWhereInput> {
    const perms = await this.rbac.getPermissionsForUser(userId);
    if (perms.has(READ_ALL)) return {};
    if (perms.has(READ_OWN)) return MENTOR_OF(userId);
    throw new ForbiddenException('You cannot see student accounts');
  }

  // ── Hours ───────────────────────────────────────────────────────────────────

  private async hoursFor(db: PrismaService | PrismaTxClient, studentIds: string[]): Promise<Map<string, HoursSummary>> {
    const result = new Map<string, HoursSummary>();
    if (studentIds.length === 0) return result;

    // Hours used come from two places: regular classes (student attendance on a verified class record) and Mentoring
    // classes (the minutes the Mentor verified). A Mentoring class has no attendance rows, and any class record that
    // belongs to a Mentoring session is left out of the first query, so no class is ever counted twice.
    const [bought, used, mentoringUsed, exceptions, additional] = await Promise.all([
      db.invoice.groupBy({
        by: ['studentId'],
        where: { studentId: { in: studentIds }, billType: { not: null }, status: { not: InvoiceStatus.VOIDED }, hoursPurchased: { not: null } },
        _sum: { hoursPurchased: true },
      }),
      db.$queryRaw<Array<{ studentId: string; minutes: number | null }>>`
        SELECT sa."student_id" AS "studentId",
               SUM(COALESCE(
                 tcr."worked_minutes",
                 CASE WHEN tcr."actual_start" IS NOT NULL AND tcr."actual_end" IS NOT NULL
                      THEN EXTRACT(EPOCH FROM (tcr."actual_end" - tcr."actual_start")) / 60
                      ELSE EXTRACT(EPOCH FROM (tcr."scheduled_end" - tcr."scheduled_start")) / 60 END
               ))::float8 AS "minutes"
        FROM "student_attendances" sa
        JOIN "tutor_class_records" tcr ON tcr."id" = sa."tutor_class_record_id"
        WHERE tcr."status" = 'VERIFIED'
          AND sa."status" IN ('PRESENT', 'LATE')
          AND sa."student_id" IN (${Prisma.join(studentIds)})
          AND NOT EXISTS (SELECT 1 FROM "mentoring_class_sessions" mcs WHERE mcs."id" = tcr."session_id")
        GROUP BY sa."student_id"`,
      db.$queryRaw<Array<{ studentId: string; minutes: number | null }>>`
        SELECT ma."student_id" AS "studentId", SUM(mcs."verified_minutes")::float8 AS "minutes"
        FROM "mentoring_class_sessions" mcs
        JOIN "mentoring_activations" ma ON ma."id" = mcs."activation_id"
        WHERE mcs."status" = 'VERIFIED'
          AND mcs."verified_minutes" > 0
          AND ma."student_id" IN (${Prisma.join(studentIds)})
        GROUP BY ma."student_id"`,
      db.hourException.groupBy({ by: ['studentId'], where: { studentId: { in: studentIds } }, _sum: { hours: true } }),
      db.invoice.groupBy({
        by: ['studentId'],
        where: { studentId: { in: studentIds }, billType: BillType.ADDITIONAL_HOURS, status: { not: InvoiceStatus.VOIDED } },
        _count: { _all: true },
      }),
    ]);

    const boughtMap = new Map(bought.map((b) => [b.studentId, b._sum.hoursPurchased ?? ZERO]));
    const minutesUsed = new Map<string, number>();
    for (const u of [...used, ...mentoringUsed]) minutesUsed.set(u.studentId, (minutesUsed.get(u.studentId) ?? 0) + (u.minutes ?? 0));
    const usedMap = new Map([...minutesUsed].map(([id, minutes]) => [id, new Prisma.Decimal((minutes / 60).toFixed(2))]));
    const excMap = new Map(exceptions.map((e) => [e.studentId, e._sum.hours ?? ZERO]));
    const additionalSet = new Set(additional.map((a) => a.studentId));
    for (const id of studentIds) {
      result.set(id, summariseHours(boughtMap.get(id) ?? ZERO, usedMap.get(id) ?? ZERO, excMap.get(id) ?? ZERO, additionalSet.has(id)));
    }
    return result;
  }

  /** The hours of every student who has a bill. */
  async billedHours(only?: string[]): Promise<Map<string, HoursSummary>> {
    const students = await this.prisma.student.findMany({
      where: {
        ...(only ? { id: { in: only } } : {}),
        // The same students the nightly check looks at, without those whose bill is still a draft.
        invoices: { some: { billType: { not: null }, status: { notIn: [InvoiceStatus.DRAFT, InvoiceStatus.VOIDED] } } },
      },
      select: { id: true },
    });
    return this.hoursFor(this.prisma, students.map((s) => s.id));
  }

  // ── List ────────────────────────────────────────────────────────────────────

  async list(query: ListStudentAccountsQueryDto, userId: string) {
    const scope = await this.scopeFor(userId);
    const LIVE_BILL = { billType: { not: null }, status: { not: InvoiceStatus.VOIDED } } as const;
    // Every word must match somewhere, so "Sara Nair" or a parent's full name finds the student.
    const words = query.search?.trim() ? query.search.trim().split(/\s+/).slice(0, 5) : [];
    const students = await this.prisma.student.findMany({
      where: {
        ...scope,
        invoices: { some: LIVE_BILL },
        ...(words.length
          ? {
              AND: words.map((w) => ({
                OR: [
                  { firstName: { contains: w, mode: 'insensitive' as const } },
                  { lastName: { contains: w, mode: 'insensitive' as const } },
                  { businessId: { contains: w, mode: 'insensitive' as const } },
                  { lead: { firstName: { contains: w, mode: 'insensitive' as const } } },
                  { lead: { lastName: { contains: w, mode: 'insensitive' as const } } },
                ],
              })),
            }
          : {}),
      },
      select: {
        id: true,
        businessId: true,
        firstName: true,
        lastName: true,
        enrollmentState: true,
        lead: { select: { firstName: true, lastName: true } },
        invoices: {
          where: LIVE_BILL,
          select: { currency: true, total: true, amountPaid: true, outstanding: true, status: true, dueDate: true, productName: true, billingMonth: true, issuedAt: true, createdAt: true },
        },
      },
    });

    // Course, payment status and billing period describe bills: a student matches when one bill matches them all.
    const from = query.periodFrom ? new Date(`${query.periodFrom}T00:00:00.000Z`) : null;
    const to = query.periodTo ? new Date(`${query.periodTo}T00:00:00.000Z`) : null;
    const course = query.course?.trim().toLowerCase();
    const billFilter = Boolean(course || query.paymentStatus || from || to);
    const billMatches = (b: (typeof students)[number]['invoices'][number]) => {
      if (course && (b.productName ?? '').trim().toLowerCase() !== course) return false;
      if (query.paymentStatus && paymentStatusOf(b) !== query.paymentStatus) return false;
      if (from || to) {
        // A monthly bill belongs to its billing month; any other bill to the day it was made.
        const when = b.billingMonth ?? startOfUtcDay(b.issuedAt ?? b.createdAt);
        if (from && when < from) return false;
        if (to && when > to) return false;
      }
      return true;
    };
    const matched = billFilter ? students.filter((s) => s.invoices.some(billMatches)) : students;

    const hours = await this.hoursFor(this.prisma, matched.map((s) => s.id));
    const rank = { NEGATIVE: 0, ZERO: 1, POSITIVE: 2 } as const;

    const rows = matched
      .map((s) => {
        const h = hours.get(s.id) as HoursSummary;
        const byCurrency = new Map<Currency, { billed: Prisma.Decimal; collected: Prisma.Decimal; outstanding: Prisma.Decimal }>();
        let overdue = false;
        for (const inv of s.invoices) {
          const t = byCurrency.get(inv.currency) ?? { billed: ZERO, collected: ZERO, outstanding: ZERO };
          byCurrency.set(inv.currency, { billed: t.billed.add(inv.total), collected: t.collected.add(inv.amountPaid), outstanding: t.outstanding.add(inv.outstanding) });
          if (paymentStatusOf(inv) === 'OVERDUE') overdue = true;
        }
        return {
          id: s.id,
          businessId: s.businessId,
          name: [s.firstName, s.lastName].filter(Boolean).join(' '),
          parentName: [s.lead.firstName, s.lead.lastName].filter(Boolean).join(' ') || null,
          enrollmentState: s.enrollmentState,
          totals: [...byCurrency.entries()].map(([currency, t]) => ({
            currency,
            billed: t.billed.toFixed(2),
            collected: t.collected.toFixed(2),
            outstanding: t.outstanding.toFixed(2),
          })),
          overdue,
          hours: {
            purchased: h.purchased.toFixed(2),
            consumed: h.consumed.toFixed(2),
            remaining: h.remaining.toFixed(2),
            uncovered: h.uncovered.toFixed(2),
            state: h.state,
            additionalBill: h.additionalBill,
          },
        };
      })
      .filter((r) => (query.hours ? r.hours.state === query.hours : true))
      .filter((r) => (query.additionalBill ? r.hours.additionalBill === query.additionalBill : true))
      .sort((a, b) => rank[a.hours.state] - rank[b.hours.state] || a.name.localeCompare(b.name));

    const pageSize = query.pageSize ?? 25;
    const page = query.page ?? 1;
    return {
      data: rows.slice((page - 1) * pageSize, page * pageSize),
      pagination: { page, pageSize, total: rows.length, hasNextPage: page * pageSize < rows.length },
    };
  }

  /** Choices for the Student Accounts filters: every course or subject that has a live bill. */
  async filterOptions(userId: string) {
    await this.scopeFor(userId);
    const rows = await this.prisma.invoice.findMany({
      where: { billType: { not: null }, status: { not: InvoiceStatus.VOIDED }, productName: { not: null } },
      distinct: ['productName'],
      select: { productName: true },
      orderBy: { productName: 'asc' },
    });
    const courses = [...new Set(rows.map((r) => r.productName?.trim()).filter((v): v is string => !!v))];
    return { courses };
  }

  // ── One student ─────────────────────────────────────────────────────────────

  async get(studentId: string, userId: string) {
    const scope = await this.scopeFor(userId);
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, ...scope },
      select: {
        id: true,
        businessId: true,
        firstName: true,
        lastName: true,
        currentGrade: true,
        enrollmentState: true,
        lead: { select: { firstName: true, lastName: true } },
        invoices: {
          where: { billType: { not: null } },
          orderBy: { createdAt: 'desc' },
          include: { collections: { orderBy: { createdAt: 'asc' }, include: { receipts: true } } },
        },
        hourExceptions: { orderBy: { createdAt: 'desc' } },
        unbilledOutstanding: { where: { status: UnbilledStatus.OPEN } },
      },
    });
    if (!student) throw new NotFoundException('Student not found');

    // Opening a student's account also checks their hours, so alerts go out without waiting for a nightly run.
    await this.evaluate(studentId);
    const h = (await this.hoursFor(this.prisma, [studentId])).get(studentId) as HoursSummary;
    const names = await this.directory.displayNames(student.hourExceptions.map((e) => e.createdBy));

    const live = student.invoices.filter((i) => i.status !== InvoiceStatus.VOIDED);
    const totals = new Map<Currency, { billed: Prisma.Decimal; paid: Prisma.Decimal; owed: Prisma.Decimal }>();
    for (const i of live) {
      const t = totals.get(i.currency) ?? { billed: ZERO, paid: ZERO, owed: ZERO };
      totals.set(i.currency, { billed: t.billed.add(i.total), paid: t.paid.add(i.amountPaid), owed: t.owed.add(i.outstanding) });
    }

    return {
      student: {
        id: student.id,
        businessId: student.businessId,
        name: [student.firstName, student.lastName].filter(Boolean).join(' '),
        grade: student.currentGrade,
        enrollmentState: student.enrollmentState,
        parentName: [student.lead.firstName, student.lead.lastName].filter(Boolean).join(' ') || null,
      },
      totals: [...totals.entries()].map(([currency, t]) => ({ currency, billed: t.billed.toFixed(2), paid: t.paid.toFixed(2), outstanding: t.owed.toFixed(2) })),
      hours: {
        purchased: h.purchased.toFixed(2),
        consumed: h.consumed.toFixed(2),
        remaining: h.remaining.toFixed(2),
        state: h.state,
        exceptionHours: h.exceptionHours.toFixed(2),
        uncovered: h.uncovered.toFixed(2),
        additionalBill: h.additionalBill,
      },
      bills: student.invoices.map((i) => ({
        id: i.id,
        businessId: i.businessId,
        billType: i.billType,
        billDate: i.issuedAt ?? i.createdAt,
        productName: i.productName,
        billingMonth: i.billingMonth,
        hoursPurchased: i.hoursPurchased?.toFixed(2) ?? null,
        currency: i.currency,
        total: i.total.toFixed(2),
        amountPaid: i.amountPaid.toFixed(2),
        outstanding: i.outstanding.toFixed(2),
        dueDate: i.dueDate,
        paymentStatus: paymentStatusOf(i),
        payments: i.collections.map((c) => {
          const receipt = c.receipts.find((r) => r.isValid);
          return { id: c.id, businessId: c.businessId, amount: c.amount.toFixed(2), collectedAt: c.collectedAt, status: c.status, receiptId: receipt?.id ?? null, receiptNumber: receipt?.businessId ?? null };
        }),
      })),
      unbilled: student.unbilledOutstanding.map((u) => ({ id: u.id, businessId: u.businessId, amount: u.amount.toFixed(2), currency: u.currency, reason: u.reason })),
      exceptions: student.hourExceptions.map((e) => ({ id: e.id, hours: e.hours.toFixed(2), reason: e.reason, by: names.get(e.createdBy) ?? null, at: e.createdAt })),
    };
  }

  // ── Exceptions ──────────────────────────────────────────────────────────────

  /** Marks excess hours as not chargeable. Cannot exceed what is actually uncovered. */
  async createException(studentId: string, dto: CreateHourExceptionDto, userId: string) {
    const hours = new Prisma.Decimal(dto.hours);
    if (hours.lte(0)) throw new BadRequestException('Hours must be greater than zero');
    const h = (await this.hoursFor(this.prisma, [studentId])).get(studentId);
    if (!h) throw new NotFoundException('Student not found');
    if (h.uncovered.lte(0)) throw new BadRequestException('There are no excess hours waiting for a bill or an exception');
    if (hours.gt(h.uncovered)) {
      throw new BadRequestException(`Only ${h.uncovered.toFixed(2)} hours are uncovered. Record up to that many.`);
    }

    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.hourException.create({ data: { studentId, hours, reason: dto.reason.trim(), createdBy: userId } });
      await this.audit.recordInTx(tx, {
        entityType: 'STUDENT',
        entityId: studentId,
        action: 'HOURS_EXCEPTION_RECORDED',
        actorUserId: userId,
        reason: dto.reason,
        newValue: { hours: hours.toFixed(2) },
      });
      return created;
    });
    await this.evaluate(studentId);
    return row;
  }

  // ── Alerts ──────────────────────────────────────────────────────────────────

  /**
   * Sends zero-hour, negative-hour and missing-bill alerts once each time a student enters that state.
   * An alert only tells people; it never creates a bill or charges anyone.
   */
  async evaluate(studentId: string): Promise<{ sent: number }> {
    const h = (await this.hoursFor(this.prisma, [studentId])).get(studentId);
    if (!h) return { sent: 0 };
    const student = await this.prisma.student.findUnique({ where: { id: studentId }, select: { firstName: true, lastName: true, businessId: true } });
    if (!student) return { sent: 0 };
    const name = [student.firstName, student.lastName].filter(Boolean).join(' ');

    const messages: Array<{ type: string; message: string }> = [];
    await this.prisma.$transaction(async (tx) => {
      await tx.studentHoursAlertState.upsert({ where: { studentId }, create: { studentId, balanceState: HoursBalanceState.POSITIVE, missingBillAlerted: false }, update: {} });
      await tx.$queryRaw`SELECT 1 FROM "student_hours_alert_state" WHERE "student_id" = ${studentId} FOR UPDATE`;
      const state = await tx.studentHoursAlertState.findUniqueOrThrow({ where: { studentId } });

      if (h.state === HoursBalanceState.ZERO && state.balanceState !== HoursBalanceState.ZERO) {
        messages.push({ type: 'STUDENT_HOURS_ZERO', message: `${name} (${student.businessId}) has used all purchased hours.` });
      }
      if (h.state === HoursBalanceState.NEGATIVE && state.balanceState !== HoursBalanceState.NEGATIVE) {
        messages.push({ type: 'STUDENT_HOURS_NEGATIVE', message: `${name} (${student.businessId}) is ${h.remaining.abs().toFixed(2)} hours over what was bought.` });
      }
      const missing = h.uncovered.gt(0);
      if (missing && !state.missingBillAlerted) {
        messages.push({ type: 'STUDENT_HOURS_MISSING_BILL', message: `${name} (${student.businessId}) has ${h.uncovered.toFixed(2)} hours that no bill covers. Create a bill or record an exception.` });
      }
      if (h.state !== state.balanceState || missing !== state.missingBillAlerted) {
        await tx.studentHoursAlertState.update({ where: { studentId }, data: { balanceState: h.state, missingBillAlerted: missing } });
      }
    });

    if (messages.length === 0) return { sent: 0 };
    // Finance and Academics roles as configured, plus the student's own Mentor (client document Module 5).
    const configured = await this.directory.usersWithPermission(ALERT_RECEIVE);
    const activation = await this.prisma.mentoringActivation.findFirst({
      where: { studentId, status: { not: 'CANCELLED' }, currentMentorUserId: { not: null } },
      select: { currentMentorUserId: true },
    });
    const recipients = [...new Set([...configured, ...(activation?.currentMentorUserId ? [activation.currentMentorUserId] : [])])];
    if (recipients.length === 0) return { sent: 0 };
    await this.prisma.notification.createMany({
      data: messages.flatMap((m) =>
        recipients.map((recipientUserId) => ({
          recipientUserId,
          type: m.type,
          entityType: 'Student',
          entityId: studentId,
          action: `/finance/students/${studentId}`,
          message: m.message,
        })),
      ),
    });
    return { sent: messages.length };
  }

  /** Checks every billed student. Safe to run repeatedly: each state change alerts only once. */
  async evaluateAll() {
    const students = await this.prisma.student.findMany({
      where: { invoices: { some: { billType: { not: null }, status: { not: InvoiceStatus.VOIDED } } } },
      select: { id: true },
    });
    let alerts = 0;
    for (const s of students) alerts += (await this.evaluate(s.id)).sent;
    return { checked: students.length, alertsSent: alerts };
  }
}
