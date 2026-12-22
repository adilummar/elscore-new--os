import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Currency, ExpenseCategory, ExpenseDepartment, ExpenseSource, Prisma, TutorLineIssue, TutorStatementStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../../common/prisma/prisma.service';
import { ExpenseService } from '../expenses/expense.service';
import { expensePaymentStatus, needsApproval } from '../expenses/expense.util';
import { DirectoryService } from '../receivables/directory.service';

import { AdjustStatementDto, ListStatementsQuery, PrepareTutorPaymentsDto, StatementScopeQuery } from './dto/tutor-payments.dto';
import { NOT_ELIGIBLE_ISSUES, UNDER_REVIEW_ISSUES, classHours, lineAmount, lineIssue, monthRange } from './tutor-payments.util';

type ClassRow = Prisma.TutorClassRecordGetPayload<object>;

const ZERO = new Prisma.Decimal(0);
const OPEN: TutorStatementStatus[] =[TutorStatementStatus.PENDING_REVIEW, TutorStatementStatus.RETURNED];

/** Classes with no usable currency are grouped with AED so they still show up (as "no rate") instead of vanishing. */
const currencyOf = (c: ClassRow): Currency => (c.currency === 'INR' ? Currency.INR : Currency.AED);

/**
 * Tutor Payments. Verified class records become one statement per tutor, month and currency. Finance
 * reviews and finalizes it; finalizing hands a verified expense to Expenses, which is where the money is
 * actually paid, so there is a single payment path for every kind of outgoing money.
 */
@Injectable()
export class TutorPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly audit: AuditService,
    private readonly expenses: ExpenseService,
    private readonly directory: DirectoryService,
  ) {}

  // ── Preparing ───────────────────────────────────────────────────────────────

  /** Classes that are verified, payroll-ready and not on a live statement, up to the end of the period. */
  private async readyClasses(db: PrismaService | PrismaTxClient, period: string, tutorUserId?: string): Promise<ClassRow[]> {
    const { end } = monthRange(period);
    return db.tutorClassRecord.findMany({
      where: {
        status: 'VERIFIED',
        isPayrollReady: true,
        scheduledStart: { lt: end },
        ...(tutorUserId ? { tutorId: tutorUserId } : {}),
        paymentLines: { none: { active: true } },
        // A class already in a live HR tutor payable run is paid there, never here as well.
        payableItems: { none: { payableRun: { status: { in: ['DRAFT', 'FINALIZED'] } } } },
      },
      orderBy: { scheduledStart: 'asc' },
    });
  }

  /** What preparing would do, without saving anything. */
  async preview(period: string) {
    const classes = await this.readyClasses(this.prisma, period);
    const byTutor = new Map<string, { currency: Currency; classes: number; hours: Prisma.Decimal; amount: Prisma.Decimal; issues: number }>();
    for (const c of classes) {
      const key = `${c.tutorId}|${currencyOf(c)}`;
      const row = byTutor.get(key) ?? { currency: currencyOf(c), classes: 0, hours: new Prisma.Decimal(0), amount: new Prisma.Decimal(0), issues: 0 };
      const hours = classHours(c);
      const issue = lineIssue(c);
      row.classes++;
      if (issue === TutorLineIssue.NONE) {
        row.hours = row.hours.add(hours);
        row.amount = row.amount.add(lineAmount(hours, c.appliedRate, issue));
      } else row.issues++;
      byTutor.set(key, row);
    }
    const names = await this.directory.displayNames([...byTutor.keys()].map((k) => k.split('|')[0]));
    return [...byTutor.entries()].map(([key, r]) => ({
      tutorUserId: key.split('|')[0],
      tutorName: names.get(key.split('|')[0]) ?? 'Unknown tutor',
      currency: r.currency,
      classes: r.classes,
      eligibleHours: r.hours.toFixed(2),
      estimatedAmount: r.amount.toFixed(2),
      needAttention: r.issues,
    }));
  }

  async prepare(dto: PrepareTutorPaymentsDto, userId: string) {
    const classes = await this.readyClasses(this.prisma, dto.period, dto.tutorUserId);
    const groups = new Map<string, ClassRow[]>();
    for (const c of classes) {
      const key = `${c.tutorId}|${currencyOf(c)}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }

    let created = 0;
    let updated = 0;
    let added = 0;
    let skipped = 0;
    for (const [key, rows] of groups) {
      const [tutorUserId, currency] = key.split('|') as [string, Currency];
      await this.prisma.$transaction(async (tx) => {
        const live = await tx.tutorPaymentStatement.findFirst({
          where: { tutorUserId, period: dto.period, currency, status: { not: TutorStatementStatus.CANCELLED } },
        });
        if (live && !OPEN.includes(live.status)) {
          skipped += rows.length; // already finalized: these classes carry into the next period's statement
          return;
        }
        const statement =
          live ??
          (await tx.tutorPaymentStatement.create({
            data: { businessId: await this.idGenerator.nextIdInTx(tx, 'TPS'), tutorUserId, period: dto.period, currency, preparedBy: userId },
          }));
        await this.fill(tx, statement.id, rows);
        if (live) {
          await tx.tutorPaymentStatement.update({ where: { id: live.id }, data: { status: TutorStatementStatus.PENDING_REVIEW } });
          updated++;
        } else created++;
        added += rows.length;
        await this.audit.recordInTx(tx, {
          entityType: 'TUTOR_PAYMENT_STATEMENT',
          entityId: statement.id,
          action: live ? 'TUTOR_STATEMENT_UPDATED' : 'TUTOR_STATEMENT_PREPARED',
          actorUserId: userId,
          newValue: { period: dto.period, classesAdded: rows.length },
        });
      });
    }
    return { statementsCreated: created, statementsUpdated: updated, classesAdded: added, classesLeftForNextPeriod: skipped };
  }

  private async fill(tx: PrismaTxClient, statementId: string, rows: ClassRow[]) {
    await tx.tutorPaymentLine.createMany({
      data: rows.map((c) => {
        const hours = classHours(c);
        const issue = lineIssue(c);
        return {
          statementId,
          classRecordId: c.id,
          classDate: c.scheduledStart,
          hours,
          rate: c.appliedRate,
          amount: lineAmount(hours, c.appliedRate, issue),
          issue,
        };
      }),
    });
    await this.recompute(tx, statementId);
  }

  private async recompute(tx: PrismaTxClient, statementId: string) {
    const lines = await tx.tutorPaymentLine.findMany({ where: { statementId, active: true, issue: TutorLineIssue.NONE } });
    const eligibleHours = lines.reduce((s, l) => s.add(l.hours), new Prisma.Decimal(0));
    const eligibleAmount = lines.reduce((s, l) => s.add(l.amount), new Prisma.Decimal(0));
    const current = await tx.tutorPaymentStatement.findUniqueOrThrow({ where: { id: statementId } });
    return tx.tutorPaymentStatement.update({
      where: { id: statementId },
      data: { eligibleHours, eligibleAmount, totalAmount: eligibleAmount.add(current.adjustmentAmount) },
    });
  }

  /** Re-reads the classes after Tutor HR fixed a rate or a record. Only before the statement is finalized. */
  async refresh(id: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const statement = await this.openOrThrow(tx, id);
      await tx.tutorPaymentLine.updateMany({ where: { statementId: id, active: true }, data: { active: false } });
      const classes = (await this.readyClasses(tx, statement.period, statement.tutorUserId)).filter((c) => currencyOf(c) === statement.currency);
      if (classes.length > 0) await this.fill(tx, id, classes);
      else await this.recompute(tx, id);
      await tx.tutorPaymentStatement.update({ where: { id }, data: { status: TutorStatementStatus.PENDING_REVIEW, reviewNote: null } });
      await this.audit.recordInTx(tx, { entityType: 'TUTOR_PAYMENT_STATEMENT', entityId: id, action: 'TUTOR_STATEMENT_REFRESHED', actorUserId: userId });
    });
    return this.get(id);
  }

  // ── Finance review ──────────────────────────────────────────────────────────

  /** A signed adjustment, for example a bonus or a correction, with the reason kept on the statement. */
  async adjust(id: string, dto: AdjustStatementDto, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const statement = await this.openOrThrow(tx, id);
      const amount = new Prisma.Decimal(dto.amount);
      if (statement.eligibleAmount.add(amount).lt(0)) throw new BadRequestException('The adjustment cannot take the total below zero');
      // Adjustment and total change together: the database insists total = eligible + adjustment at every step.
      await tx.tutorPaymentStatement.update({
        where: { id },
        data: { adjustmentAmount: amount, adjustmentNote: amount.isZero() ? null : dto.note.trim(), totalAmount: statement.eligibleAmount.add(amount) },
      });
      await this.audit.recordInTx(tx, { entityType: 'TUTOR_PAYMENT_STATEMENT', entityId: id, action: 'TUTOR_STATEMENT_ADJUSTED', actorUserId: userId, reason: dto.note, newValue: { adjustment: amount.toFixed(2) } });
    });
    return this.get(id);
  }

  async returnToPreparer(id: string, note: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.tutorPaymentStatement.updateMany({ where: { id, status: TutorStatementStatus.PENDING_REVIEW }, data: { status: TutorStatementStatus.RETURNED, reviewNote: note } });
      if (claimed.count === 0) throw new ConflictException('Only statements waiting for review can be sent back');
      await this.audit.recordInTx(tx, { entityType: 'TUTOR_PAYMENT_STATEMENT', entityId: id, action: 'TUTOR_STATEMENT_RETURNED', actorUserId: userId, reason: note });
    });
    return this.get(id);
  }

  /**
   * Finalize: checks the statement, then creates one VERIFIED expense for the total. Finalizer must differ
   * from whoever prepared it. From here the money is paid, approved and reversed in Expenses.
   */
  async finalize(id: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const statement = await tx.tutorPaymentStatement.findUnique({ where: { id } });
      if (!statement) throw new NotFoundException('Statement not found');
      if (statement.status !== TutorStatementStatus.PENDING_REVIEW) throw new ConflictException('Only statements waiting for review can be finalized');
      if (statement.preparedBy === userId) throw new ForbiddenException('You prepared this statement, so someone else has to finalize it');

      const noRate = await tx.tutorPaymentLine.count({ where: { statementId: id, active: true, issue: TutorLineIssue.NO_RATE } });
      if (noRate > 0) throw new BadRequestException(`${noRate} class${noRate === 1 ? ' has' : 'es have'} no rate on record. Ask Tutor HR to set the rate, then refresh the statement.`);
      if (statement.totalAmount.lte(0)) throw new BadRequestException('There is nothing payable on this statement');

      // HR may have put one of these classes in a tutor payable run after this statement was prepared. It is paid only once.
      const inHrRun = await tx.tutorPaymentLine.findFirst({
        where: { statementId: id, active: true, classRecord: { payableItems: { some: { payableRun: { status: { in: ['DRAFT', 'FINALIZED'] } } } } } },
        include: { classRecord: { select: { businessId: true } } },
      });
      if (inHrRun) throw new ConflictException(`Class ${inHrRun.classRecord.businessId} is already in an HR tutor payable run. Refresh this statement to leave it out, then finalize.`);

      const names = await this.directory.displayNames([statement.tutorUserId]);
      const tutorName = names.get(statement.tutorUserId) ?? 'Tutor';
      const expense = await this.expenses.receiveFromModule(
        {
          sourceModule: ExpenseSource.ACADEMICS,
          sourceReference: `TUTORPAY-${statement.id}`,
          expenseDate: new Date(),
          department: ExpenseDepartment.ACADEMICS,
          category: ExpenseCategory.TUTOR_PAYMENTS,
          description: `Tutor payment ${statement.period}: ${tutorName} (${statement.businessId})`,
          payeeName: tutorName,
          amount: statement.totalAmount,
          currency: statement.currency,
          actorUserId: statement.preparedBy,
        },
        tx,
        { autoVerifiedBy: userId },
      );

      const claimed = await tx.tutorPaymentStatement.updateMany({
        where: { id, status: TutorStatementStatus.PENDING_REVIEW },
        data: { status: TutorStatementStatus.FINALIZED, finalizedBy: userId, finalizedAt: new Date(), expenseId: expense.id },
      });
      if (claimed.count === 0) throw new ConflictException('This statement was just finalized by someone else');
      await this.audit.recordInTx(tx, {
        entityType: 'TUTOR_PAYMENT_STATEMENT',
        entityId: id,
        action: 'TUTOR_STATEMENT_FINALIZED',
        actorUserId: userId,
        newValue: { total: statement.totalAmount.toFixed(2), expense: expense.businessId },
      });
    });
    return this.get(id);
  }

  /** Cancel a statement so its classes can be prepared again. A finalized one needs its expense unpaid. */
  async cancel(id: string, reason: string, userId: string) {
    const statement = await this.prisma.tutorPaymentStatement.findUnique({ where: { id } });
    if (!statement) throw new NotFoundException('Statement not found');
    if (statement.status === TutorStatementStatus.CANCELLED) throw new ConflictException('This statement is already cancelled');

    if (statement.status === TutorStatementStatus.FINALIZED && statement.expenseId) {
      const expense = await this.prisma.expense.findUnique({ where: { id: statement.expenseId } });
      if (expense && !expense.cancelledAt) {
        if (expense.amountPaid.gt(0)) throw new BadRequestException('Part of this has been paid. Reverse the payments in Money out first.');
        await this.expenses.cancel(expense.id, `Tutor statement cancelled: ${reason}`, userId);
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.tutorPaymentStatement.update({ where: { id }, data: { status: TutorStatementStatus.CANCELLED, cancelReason: reason } });
      await tx.tutorPaymentLine.updateMany({ where: { statementId: id, active: true }, data: { active: false } });
      await this.audit.recordInTx(tx, { entityType: 'TUTOR_PAYMENT_STATEMENT', entityId: id, action: 'TUTOR_STATEMENT_CANCELLED', actorUserId: userId, reason });
    });
    return this.get(id);
  }

  // ── Reading ─────────────────────────────────────────────────────────────────

  /** Period, tutor search and tutor department: what both the list and the totals narrow by. */
  private async scopeWhere(query: StatementScopeQuery): Promise<Prisma.TutorPaymentStatementWhereInput[]> {
    const and: Prisma.TutorPaymentStatementWhereInput[] = [];
    if (query.period) and.push({ period: query.period });
    // Periods are "YYYY-MM", so text order is month order.
    if (query.periodFrom || query.periodTo) and.push({ period: { ...(query.periodFrom ? { gte: query.periodFrom } : {}), ...(query.periodTo ? { lte: query.periodTo } : {}) } });

    const words = query.search?.trim() ? query.search.trim().split(/\s+/).slice(0, 5) : [];
    if (words.length || query.department) {
      const users = await this.prisma.user.findMany({
        where: {
          AND: [
            ...words.map((w) => ({
              OR: [
                { email: { contains: w, mode: 'insensitive' as const } },
                { employee: { firstName: { contains: w, mode: 'insensitive' as const } } },
                { employee: { lastName: { contains: w, mode: 'insensitive' as const } } },
                { employee: { businessId: { contains: w, mode: 'insensitive' as const } } },
              ],
            })),
            ...(query.department ? [{ employee: { departmentId: query.department } }] : []),
          ],
        },
        select: { id: true },
        take: 500,
      });
      and.push({ tutorUserId: { in: users.map((u) => u.id) } });
    }
    return and;
  }

  async list(query: ListStatementsQuery) {
    const and = await this.scopeWhere(query);
    and.push(query.status ? { status: query.status } : { status: { not: TutorStatementStatus.CANCELLED } });

    if (query.paymentStatus) {
      // Paying happens on the statement's expense, so a payment state means a finalized statement.
      const paid =
        query.paymentStatus === 'UNPAID'
          ? Prisma.sql`"amount_paid" = 0`
          : query.paymentStatus === 'PARTIALLY_PAID'
            ? Prisma.sql`"amount_paid" > 0 AND "amount_paid" < "amount"`
            : Prisma.sql`"amount_paid" >= "amount"`;
      const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT e."id" FROM "expenses" e
        WHERE e."cancelled_at" IS NULL AND ${paid}
          AND EXISTS (SELECT 1 FROM "tutor_payment_statements" s WHERE s."expense_id" = e."id")`;
      and.push({ status: TutorStatementStatus.FINALIZED, expenseId: { in: rows.map((r) => r.id) } });
    }
    if (query.subject) and.push({ lines: { some: { active: true, classRecord: { rateSubject: { equals: query.subject, mode: 'insensitive' } } } } });
    if (query.grade) and.push({ lines: { some: { active: true, classRecord: { rateGrade: { equals: query.grade, mode: 'insensitive' } } } } });
    if (query.eligibility === 'ELIGIBLE') and.push({ lines: { some: { active: true, issue: TutorLineIssue.NONE } } });
    if (query.eligibility === 'NOT_ELIGIBLE') and.push({ lines: { some: { active: true, issue: { in: NOT_ELIGIBLE_ISSUES } } } });
    if (query.eligibility === 'UNDER_REVIEW') and.push({ lines: { some: { active: true, issue: { in: UNDER_REVIEW_ISSUES } } } });

    const where: Prisma.TutorPaymentStatementWhereInput = { AND: and };
    const pageSize = query.pageSize ?? 25;
    const page = query.page ?? 1;
    const [total, rows] = await Promise.all([
      this.prisma.tutorPaymentStatement.count({ where }),
      this.prisma.tutorPaymentStatement.findMany({ where, orderBy: [{ period: 'desc' }, { createdAt: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const names = await this.directory.displayNames(rows.map((r) => r.tutorUserId));
    const expenses = await this.prisma.expense.findMany({ where: { id: { in: rows.map((r) => r.expenseId).filter((v): v is string => !!v) } }, include: { payments: { where: { status: 'POSTED' }, select: { accountId: true } } } });
    const byId = new Map(expenses.map((e) => [e.id, e]));
    const accountName = await this.accountNames();
    const issues = await this.prisma.tutorPaymentLine.groupBy({
      by: ['statementId'],
      where: { statementId: { in: rows.map((r) => r.id) }, active: true, issue: { not: TutorLineIssue.NONE } },
      _count: true,
    });
    const issueMap = new Map(issues.map((i) => [i.statementId, i._count]));
    const employees = await this.prisma.employee.findMany({
      where: { userId: { in: rows.map((r) => r.tutorUserId) } },
      select: { userId: true, businessId: true, department: { select: { name: true } } },
    });
    const employeeOf = new Map(employees.map((e) => [e.userId, e]));
    return {
      data: rows.map((r) => ({
        ...this.present(r, names.get(r.tutorUserId), r.expenseId ? byId.get(r.expenseId) : undefined, issueMap.get(r.id) ?? 0, accountName),
        tutorCode: employeeOf.get(r.tutorUserId)?.businessId ?? null,
        tutorDepartment: employeeOf.get(r.tutorUserId)?.department.name ?? null,
      })),
      pagination: { page, pageSize, total, hasNextPage: page * pageSize < total },
    };
  }

  /**
   * Payable, paid and outstanding per currency for the statements in scope. Statements still in review
   * are shown apart, since their amount can still change.
   */
  async summary(query: StatementScopeQuery) {
    const and = await this.scopeWhere(query);
    const rows = await this.prisma.tutorPaymentStatement.findMany({
      where: { AND: [...and, { status: { not: TutorStatementStatus.CANCELLED } }] },
      select: { currency: true, status: true, totalAmount: true, expenseId: true },
    });
    const expenses = await this.prisma.expense.findMany({
      where: { id: { in: rows.map((r) => r.expenseId).filter((v): v is string => !!v) } },
      select: { id: true, amountPaid: true, cancelledAt: true },
    });
    const paidOf = new Map(expenses.map((e) => [e.id, e.cancelledAt ? ZERO : e.amountPaid]));
    const totals = new Map<Currency, { inReview: Prisma.Decimal; payable: Prisma.Decimal; paid: Prisma.Decimal; statements: number }>();
    for (const r of rows) {
      const t = totals.get(r.currency) ?? { inReview: ZERO, payable: ZERO, paid: ZERO, statements: 0 };
      t.statements++;
      if (r.status === TutorStatementStatus.FINALIZED) {
        t.payable = t.payable.add(r.totalAmount);
        t.paid = t.paid.add(r.expenseId ? (paidOf.get(r.expenseId) ?? ZERO) : ZERO);
      } else {
        t.inReview = t.inReview.add(r.totalAmount);
      }
      totals.set(r.currency, t);
    }
    return [...totals.entries()].map(([currency, t]) => ({
      currency,
      statements: t.statements,
      inReview: t.inReview.toFixed(2),
      payable: t.payable.toFixed(2),
      paid: t.paid.toFixed(2),
      outstanding: Prisma.Decimal.max(t.payable.sub(t.paid), ZERO).toFixed(2),
    }));
  }

  /** Choices for the filters: subjects and grades taught on statements, and the tutors' departments. */
  async filterOptions() {
    const [subjects, grades, tutors] = await Promise.all([
      this.prisma.tutorClassRecord.findMany({ where: { paymentLines: { some: { active: true } }, rateSubject: { not: null } }, distinct: ['rateSubject'], select: { rateSubject: true } }),
      this.prisma.tutorClassRecord.findMany({ where: { paymentLines: { some: { active: true } }, rateGrade: { not: null } }, distinct: ['rateGrade'], select: { rateGrade: true } }),
      this.prisma.tutorPaymentStatement.findMany({ distinct: ['tutorUserId'], select: { tutorUserId: true } }),
    ]);
    const departments = await this.prisma.department.findMany({
      where: { employees: { some: { userId: { in: tutors.map((t) => t.tutorUserId) } } } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const sorted = (values: Array<string | null>) => [...new Set(values.filter((v): v is string => !!v?.trim()))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return { subjects: sorted(subjects.map((s) => s.rateSubject)), grades: sorted(grades.map((g) => g.rateGrade)), departments };
  }

  async get(id: string) {
    const statement = await this.prisma.tutorPaymentStatement.findUnique({
      where: { id },
      include: {
        lines: {
          where: { active: true },
          orderBy: { classDate: 'asc' },
          include: {
            classRecord: {
              select: {
                businessId: true,
                scheduledStart: true,
                scheduledEnd: true,
                rateSubject: true,
                rateGrade: true,
                submittedAt: true,
                verifiedAt: true,
                verifiedByUserId: true,
                studentAttendances: { select: { status: true, student: { select: { businessId: true, firstName: true, lastName: true } } } },
              },
            },
          },
        },
      },
    });
    if (!statement) throw new NotFoundException('Statement not found');
    const names = await this.directory.displayNames([
      statement.tutorUserId,
      statement.preparedBy,
      statement.finalizedBy ?? '',
      ...statement.lines.map((l) => l.classRecord.verifiedByUserId ?? ''),
    ]);
    const tutor = await this.prisma.employee.findUnique({ where: { userId: statement.tutorUserId }, select: { businessId: true, department: { select: { name: true } } } });
    const expense = statement.expenseId ? await this.prisma.expense.findUnique({ where: { id: statement.expenseId }, include: { payments: { where: { status: 'POSTED' }, select: { accountId: true } } } }) : null;
    const issueCount = statement.lines.filter((l) => l.issue !== TutorLineIssue.NONE).length;
    return {
      ...this.present(statement, names.get(statement.tutorUserId), expense ?? undefined, issueCount, await this.accountNames()),
      preparedByName: names.get(statement.preparedBy) ?? null,
      finalizedByName: statement.finalizedBy ? (names.get(statement.finalizedBy) ?? null) : null,
      tutorCode: tutor?.businessId ?? null,
      tutorDepartment: tutor?.department.name ?? null,
      lines: statement.lines.map((l) => ({
        id: l.id,
        classNumber: l.classRecord.businessId,
        classDate: l.classDate,
        hours: l.hours.toFixed(2),
        rate: l.rate?.toFixed(2) ?? null,
        amount: l.amount.toFixed(2),
        issue: l.issue,
        subject: l.classRecord.rateSubject,
        grade: l.classRecord.rateGrade,
        students: l.classRecord.studentAttendances.map((a) => ({
          businessId: a.student.businessId,
          name: [a.student.firstName, a.student.lastName].filter(Boolean).join(' '),
          attendance: a.status,
        })),
        classEnd: l.classRecord.scheduledEnd,
        updatedAt: l.classRecord.submittedAt,
        verifiedAt: l.classRecord.verifiedAt,
        verifiedByName: l.classRecord.verifiedByUserId ? (names.get(l.classRecord.verifiedByUserId) ?? null) : null,
      })),
    };
  }

  /** Payments keep only the account id; there are few accounts, so read every name at once. */
  private async accountNames(): Promise<Map<string, string>> {
    return new Map((await this.prisma.financeAccount.findMany({ select: { id: true, name: true } })).map((a) => [a.id, a.name]));
  }

  private present(
    s: Prisma.TutorPaymentStatementGetPayload<object>,
    tutorName: string | undefined,
    expense: (Prisma.ExpenseGetPayload<object> & { payments?: Array<{ accountId: string }> }) | undefined,
    needAttention: number,
    accountName: ReadonlyMap<string, string>,
  ) {
    return {
      id: s.id,
      businessId: s.businessId,
      tutorUserId: s.tutorUserId,
      tutorName: tutorName ?? 'Unknown tutor',
      period: s.period,
      currency: s.currency,
      status: s.status,
      eligibleHours: s.eligibleHours.toFixed(2),
      eligibleAmount: s.eligibleAmount.toFixed(2),
      adjustmentAmount: s.adjustmentAmount.toFixed(2),
      adjustmentNote: s.adjustmentNote,
      totalAmount: s.totalAmount.toFixed(2),
      reviewNote: s.reviewNote,
      cancelReason: s.cancelReason,
      needAttention,
      preparedBy: s.preparedBy,
      finalizedAt: s.finalizedAt,
      expense: expense
        ? {
            id: expense.id,
            businessId: expense.businessId,
            paymentStatus: expensePaymentStatus(expense),
            amountPaid: expense.amountPaid.toFixed(2),
            remaining: expense.amount.sub(expense.amountPaid).toFixed(2),
            requiresApproval: !expense.cancelledAt && needsApproval(expense),
            /** The accounts the payments so far came from, or null before anything is paid. */
            paidFrom: [...new Set((expense.payments ?? []).map((p) => accountName.get(p.accountId) ?? 'Unknown account'))].join(', ') || null,
          }
        : null,
    };
  }

  private async openOrThrow(tx: PrismaTxClient, id: string) {
    const statement = await tx.tutorPaymentStatement.findUnique({ where: { id } });
    if (!statement) throw new NotFoundException('Statement not found');
    if (!OPEN.includes(statement.status)) throw new ConflictException('This statement is already finalized or cancelled');
    return statement;
  }
}
