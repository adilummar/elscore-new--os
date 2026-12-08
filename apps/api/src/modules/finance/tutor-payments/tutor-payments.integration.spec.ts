/**
 * Tutor Payments integration tests against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 * Audit is stubbed (audit rows reference users); permissions come from a lookup table.
 */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { AccountService } from '../cash-bank/account.service';
import { ExchangeRateService } from '../cash-bank/exchange-rate.service';
import { LedgerService } from '../cash-bank/ledger.service';
import { ExpenseService } from '../expenses/expense.service';
import { DirectoryService } from '../receivables/directory.service';

import { TutorPaymentsService } from './tutor-payments.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Tutor payments (real database)', () => {
  let prisma: PrismaService;
  let payments: TutorPaymentsService;
  let expenses: ExpenseService;
  let accounts: AccountService;

  const run = Date.now().toString(36) + 't';
  let preparer: string;
  let reviewer: string;
  let aed: string;
  let seq = 0;

  const newUser = async (label: string) => (await prisma.user.create({ data: { email: `${label}-${run}-${++seq}@it.test`, passwordHash: 'x', status: 'ACTIVE' } })).id;

  /** One verified class. `endHoursAfterStart` of teaching, tutor updated `updatedAfterEndHours` after it ended. */
  const classFor = async (
    tutorId: string,
    day: string,
    over: Partial<Prisma.TutorClassRecordUncheckedCreateInput> & { updatedAfterEndHours?: number; hours?: number } = {},
  ) => {
    const n = ++seq;
    const start = new Date(`${day}T10:00:00Z`);
    const hours = over.hours ?? 1;
    const end = new Date(start.getTime() + hours * 3_600_000);
    const { updatedAfterEndHours, hours: _h, ...rest } = over;
    void _h;
    return prisma.tutorClassRecord.create({
      data: {
        businessId: `TCR-${run}-${n}`,
        sessionId: `SES-${run}-${n}`,
        tutorId,
        status: 'VERIFIED',
        isPayrollReady: true,
        scheduledStart: start,
        scheduledEnd: end,
        workedMinutes: hours * 60,
        appliedRate: 50,
        currency: 'AED',
        submittedAt: new Date(end.getTime() + (updatedAfterEndHours ?? 2) * 3_600_000),
        ...rest,
      },
    });
  };

  const live = (id: string) => prisma.tutorPaymentStatement.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = { recordInTx: jest.fn(), record: jest.fn() } as never;
    const rbac = { getPermissionsForUser: () => Promise.resolve(new Set<string>()) } as never;
    const ids = new IdGeneratorService(prisma);
    const ledger = new LedgerService(prisma, ids, audit);
    accounts = new AccountService(prisma, ids, audit, ledger, new ExchangeRateService(prisma, audit));
    expenses = new ExpenseService(prisma, ids, audit, ledger, rbac);
    payments = new TutorPaymentsService(prisma, ids, audit, expenses, new DirectoryService(prisma));

    preparer = await newUser('preparer');
    reviewer = await newUser('reviewer');
    aed = (await accounts.create({ name: `TP ${run} AED`, type: 'BANK', currency: 'AED', openingBalance: '100000.00', openingBalanceDate: '2026-01-01' }, preparer)).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('preparing', () => {
    it('includes only eligible classes in the money and flags the rest with a reason', async () => {
      const tutor = await newUser('tutor');
      await classFor(tutor, '2026-10-05'); // 1h x 50 = 50
      await classFor(tutor, '2026-10-06', { hours: 1.5 }); // 75
      await classFor(tutor, '2026-10-07', { updatedAfterEndHours: 13 }); // late update: not eligible
      await classFor(tutor, '2026-10-08', { appliedRate: null }); // no rate
      await classFor(tutor, '2026-10-09', { cancellation: 'TUTOR_CANCELLED' }); // cancelled
      await classFor(tutor, '2026-10-10', { status: 'SUBMITTED', isPayrollReady: false }); // not verified: ignored

      const preview = (await payments.preview('2026-10')).find((p) => p.tutorUserId === tutor);
      expect(preview).toMatchObject({ classes: 5, eligibleHours: '2.50', estimatedAmount: '125.00', needAttention: 3 });

      const result = await payments.prepare({ period: '2026-10', tutorUserId: tutor }, preparer);
      expect(result).toMatchObject({ statementsCreated: 1, classesAdded: 5 });

      const statement = (await payments.list({ period: '2026-10' })).data.find((s) => s.tutorUserId === tutor);
      expect(statement).toMatchObject({ eligibleHours: '2.50', eligibleAmount: '125.00', totalAmount: '125.00', needAttention: 3, status: 'PENDING_REVIEW' });
      const detail = await payments.get(statement!.id);
      expect(detail.lines.map((l) => l.issue).sort()).toEqual(['CANCELLED_SESSION', 'LATE_UPDATE', 'NONE', 'NONE', 'NO_RATE']);

      // Preparing again finds nothing new: classes are already on a statement
      expect(await payments.prepare({ period: '2026-10', tutorUserId: tutor }, preparer)).toMatchObject({ statementsCreated: 0, classesAdded: 0 });
    });

    it('keeps currencies on separate statements', async () => {
      const tutor = await newUser('tutor-inr');
      await classFor(tutor, '2026-09-05');
      await classFor(tutor, '2026-09-06', { currency: 'INR', appliedRate: 400 });
      const result = await payments.prepare({ period: '2026-09', tutorUserId: tutor }, preparer);
      expect(result.statementsCreated).toBe(2);
    });
  });

  describe('review and finalize', () => {
    it('blocks finalizing while a class has no rate, until Tutor HR fixes it and the statement is refreshed', async () => {
      const tutor = await newUser('tutor');
      await classFor(tutor, '2026-08-05');
      const noRate = await classFor(tutor, '2026-08-06', { appliedRate: null });
      await payments.prepare({ period: '2026-08', tutorUserId: tutor }, preparer);
      const id = (await payments.list({ period: '2026-08' })).data.find((s) => s.tutorUserId === tutor)!.id;

      await expect(payments.finalize(id, preparer)).rejects.toBeInstanceOf(ForbiddenException); // preparer cannot finalize
      await expect(payments.finalize(id, reviewer)).rejects.toThrow(/1 class has no rate/);

      await prisma.tutorClassRecord.update({ where: { id: noRate.id }, data: { appliedRate: 60 } });
      const refreshed = await payments.refresh(id, preparer);
      expect(refreshed).toMatchObject({ eligibleHours: '2.00', eligibleAmount: '110.00', needAttention: 0 });

      const done = await payments.finalize(id, reviewer);
      expect(done.status).toBe('FINALIZED');
      expect(done.expense).toMatchObject({ paymentStatus: 'UNPAID', requiresApproval: false });

      const expense = await prisma.expense.findFirstOrThrow({ where: { sourceModule: 'ACADEMICS', sourceReference: `TUTORPAY-${id}` } });
      expect(expense).toMatchObject({ category: 'TUTOR_PAYMENTS', department: 'ACADEMICS', verification: 'VERIFIED', verifiedBy: reviewer, createdBy: preparer });
      expect(expense.amount.toFixed(2)).toBe('110.00');
      await expect(payments.finalize(id, reviewer)).rejects.toBeInstanceOf(ConflictException);
    });

    it('applies an adjustment to the total, and the money is paid through Expenses', async () => {
      const tutor = await newUser('tutor');
      await classFor(tutor, '2026-07-05', { hours: 2 }); // 100
      await payments.prepare({ period: '2026-07', tutorUserId: tutor }, preparer);
      const id = (await payments.list({ period: '2026-07' })).data.find((s) => s.tutorUserId === tutor)!.id;

      await expect(payments.adjust(id, { amount: '-150.00', note: 'Too much' }, reviewer)).rejects.toBeInstanceOf(BadRequestException);
      const adjusted = await payments.adjust(id, { amount: '25.00', note: 'Attendance bonus' }, reviewer);
      expect(adjusted).toMatchObject({ eligibleAmount: '100.00', adjustmentAmount: '25.00', totalAmount: '125.00' });

      await payments.finalize(id, reviewer);
      const statement = await payments.get(id);
      const before = Number((await accounts.get(aed)).balance);
      await expenses.pay(statement.expense!.id, { accountId: aed, amount: '125.00', paidAt: new Date().toISOString().slice(0, 10), method: 'Bank transfer', idempotencyKey: `${run}-pay-${id}` }, reviewer);

      expect(Number((await accounts.get(aed)).balance)).toBe(before - 125);
      expect((await payments.get(id)).expense).toMatchObject({ paymentStatus: 'PAID', remaining: '0.00' });
      await expect(payments.adjust(id, { amount: '1.00', note: 'late' }, reviewer)).rejects.toBeInstanceOf(ConflictException);
    });

    it('can be sent back, then refreshed and reviewed again', async () => {
      const tutor = await newUser('tutor');
      await classFor(tutor, '2026-06-05');
      await payments.prepare({ period: '2026-06', tutorUserId: tutor }, preparer);
      const id = (await payments.list({ period: '2026-06' })).data.find((s) => s.tutorUserId === tutor)!.id;

      const returned = await payments.returnToPreparer(id, 'Check the November rate', reviewer);
      expect(returned).toMatchObject({ status: 'RETURNED', reviewNote: 'Check the November rate' });
      await expect(payments.finalize(id, reviewer)).rejects.toBeInstanceOf(ConflictException);
      expect((await payments.refresh(id, preparer)).status).toBe('PENDING_REVIEW');
    });
  });

  describe('one class, one payment (HR tutor payables and Finance tutor payments)', () => {
    /** Puts a class into an HR tutor payable run with the given status, as HR's Payroll & Payables would. */
    const intoHrRun = async (tutorId: string, classRecordId: string, status: 'DRAFT' | 'FINALIZED' | 'CANCELLED') => {
      const department = (await prisma.department.upsert({ where: { code: 'TUTOR_PAY_IT' }, create: { code: 'TUTOR_PAY_IT', name: 'Tutor pay test' }, update: {} })).id;
      const employee = await prisma.employee.findUnique({ where: { userId: tutorId } })
        ?? (await prisma.employee.create({ data: { businessId: `EMP-${run}-${++seq}`, userId: tutorId, departmentId: department, firstName: 'Tutor', lastName: 'Tester' } }));
      const profile = await prisma.tutorProfile.upsert({ where: { employeeId: employee.id }, create: { employeeId: employee.id }, update: {} });
      // Only one finalized HR run may exist per period, so each test run uses its own period label.
      const hrRun = await prisma.tutorPayableRun.create({ data: { businessId: `TPR-${run}-${++seq}`, periodStart: `2026-03-01#${run}-${seq}`, periodEnd: '2026-03-31', status, createdByUserId: preparer } });
      await prisma.tutorPayableItem.create({
        data: { payableRunId: hrRun.id, tutorId, tutorProfileId: profile.id, classRecordId, classDate: new Date('2026-03-05'), workedMinutes: 60, hourlyRate: 50, amount: 50 },
      });
      return hrRun;
    };

    it('leaves out a class that HR has already put in a live tutor payable run', async () => {
      const tutor = await newUser('tutor-hr');
      const inHr = await classFor(tutor, '2026-03-05');
      await classFor(tutor, '2026-03-06');
      await intoHrRun(tutor, inHr.id, 'DRAFT');

      const result = await payments.prepare({ period: '2026-03', tutorUserId: tutor }, preparer);
      expect(result).toMatchObject({ statementsCreated: 1, classesAdded: 1 });
      expect(await prisma.tutorPaymentLine.count({ where: { classRecordId: inHr.id } })).toBe(0);
    });

    it('counts a class again once the HR run holding it is cancelled', async () => {
      const tutor = await newUser('tutor-hr-cancel');
      const c = await classFor(tutor, '2026-03-07');
      await intoHrRun(tutor, c.id, 'CANCELLED');
      expect(await payments.prepare({ period: '2026-03', tutorUserId: tutor }, preparer)).toMatchObject({ classesAdded: 1 });
    });

    it('refuses to finalize a statement if HR took one of its classes after it was prepared, until it is refreshed', async () => {
      const tutor = await newUser('tutor-hr-late');
      const taken = await classFor(tutor, '2026-03-08');
      await classFor(tutor, '2026-03-09');
      await payments.prepare({ period: '2026-03', tutorUserId: tutor }, preparer);
      const statement = (await payments.list({ period: '2026-03' })).data.find((s) => s.tutorUserId === tutor)!;

      await intoHrRun(tutor, taken.id, 'FINALIZED');
      await expect(payments.finalize(statement.id, reviewer)).rejects.toThrow(/HR tutor payable run/);

      await payments.refresh(statement.id, preparer);
      expect((await live(statement.id)).eligibleAmount.toFixed(2)).toBe('50.00');
      await payments.finalize(statement.id, reviewer);
      expect((await live(statement.id)).status).toBe('FINALIZED');
    });
  });

  describe('late classes and cancellation', () => {
    it('carries a class verified after finalization into the next month, and frees classes when a statement is cancelled', async () => {
      const tutor = await newUser('tutor');
      await classFor(tutor, '2026-05-05');
      await payments.prepare({ period: '2026-05', tutorUserId: tutor }, preparer);
      const may = (await payments.list({ period: '2026-05' })).data.find((s) => s.tutorUserId === tutor)!;
      await payments.finalize(may.id, reviewer);

      await classFor(tutor, '2026-05-20'); // verified only after May was finalized
      expect(await payments.prepare({ period: '2026-05', tutorUserId: tutor }, preparer)).toMatchObject({ statementsCreated: 0, classesLeftForNextPeriod: 1 });
      expect(await payments.prepare({ period: '2026-06', tutorUserId: tutor }, preparer)).toMatchObject({ statementsCreated: 1, classesAdded: 1 });

      // Cancelling May frees its class so it can be prepared again, and cancels the unpaid expense
      const cancelled = await payments.cancel(may.id, 'Prepared by mistake', reviewer);
      expect(cancelled.status).toBe('CANCELLED');
      expect((await prisma.expense.findFirstOrThrow({ where: { sourceReference: `TUTORPAY-${may.id}` } })).cancelledAt).not.toBeNull();
      expect(await payments.prepare({ period: '2026-06', tutorUserId: tutor }, preparer)).toMatchObject({ classesAdded: 1 });
    });

    it('refuses to cancel a statement whose expense has been paid', async () => {
      const tutor = await newUser('tutor');
      await classFor(tutor, '2026-04-05');
      await payments.prepare({ period: '2026-04', tutorUserId: tutor }, preparer);
      const id = (await payments.list({ period: '2026-04' })).data.find((s) => s.tutorUserId === tutor)!.id;
      await payments.finalize(id, reviewer);
      const { expense } = await payments.get(id);
      await expenses.pay(expense!.id, { accountId: aed, amount: '20.00', paidAt: new Date().toISOString().slice(0, 10), method: 'Cash', idempotencyKey: `${run}-part-${id}` }, reviewer);
      await expect(payments.cancel(id, 'Oops', reviewer)).rejects.toThrow(/Reverse the payments/);
    });
  });

  describe('filters, totals and class details', () => {
    it('finds statements by tutor ID, department, period range, subject, eligibility and payment, and totals them', async () => {
      const dept = await prisma.department.create({ data: { code: `TP${run}`, name: `Tutors ${run}` } });
      const tutorA = await newUser('tutor-a');
      const tutorB = await newUser('tutor-b');
      const code = `EMP-${run}`;
      await prisma.employee.create({ data: { businessId: code, userId: tutorA, departmentId: dept.id, firstName: 'Noor', lastName: `Rahman${run}` } });

      const physics = await classFor(tutorA, '2025-11-05', { rateSubject: 'Physics', rateGrade: 'Grade 9', verifiedAt: new Date('2025-11-05T15:00:00Z'), verifiedByUserId: reviewer });
      await classFor(tutorA, '2025-11-06', { rateSubject: 'Physics', rateGrade: 'Grade 9', updatedAfterEndHours: 13 }); // late: not eligible
      await classFor(tutorB, '2025-12-03', { rateSubject: 'Chemistry', rateGrade: 'Grade 10' });

      const lead = await prisma.lead.create({
        data: { businessId: `LED-${run}`, firstName: 'Parent', primaryPhone: `+97150${Date.now()}`.slice(0, 15), source: 'GOOGLE', creationChannel: 'SALES_HEAD', createdByUserId: preparer, assignedToUserId: preparer },
      });
      const student = await prisma.student.create({ data: { businessId: `STU-${run}`, leadId: lead.id, firstName: 'Ayaan', lastName: 'Khan' } });
      await prisma.studentAttendance.create({
        data: { businessId: `SA-${run}`, sessionId: physics.sessionId, studentId: student.id, tutorClassRecId: physics.id, status: 'PRESENT', markedByUserId: tutorA },
      });

      await payments.prepare({ period: '2025-11', tutorUserId: tutorA }, preparer);
      await payments.prepare({ period: '2025-12', tutorUserId: tutorB }, preparer);
      const range = { periodFrom: '2025-11', periodTo: '2025-12' };
      const ids = async (q: Parameters<TutorPaymentsService['list']>[0]) => (await payments.list({ ...range, ...q })).data.map((s) => s.tutorUserId).sort();

      const a = (await payments.list({ ...range, search: code })).data;
      expect(a.map((s) => s.tutorUserId)).toEqual([tutorA]);
      expect(a[0]).toMatchObject({ tutorCode: code, tutorDepartment: dept.name });
      expect(await ids({ search: `noor rahman${run}` })).toEqual([tutorA]);
      expect(await ids({ department: dept.id })).toEqual([tutorA]);
      expect(await ids({})).toEqual([tutorA, tutorB].sort());
      expect(await ids({ periodFrom: '2025-12' })).toEqual([tutorB]);
      expect(await ids({ subject: 'physics' })).toEqual([tutorA]);
      expect(await ids({ grade: 'Grade 10' })).toEqual([tutorB]);
      expect(await ids({ eligibility: 'NOT_ELIGIBLE' })).toEqual([tutorA]);

      // Finalize A and pay part of it
      const idA = a[0].id;
      await payments.finalize(idA, reviewer);
      expect(await ids({ paymentStatus: 'UNPAID' })).toEqual([tutorA]);
      const { expense } = await payments.get(idA);
      await expenses.pay(expense!.id, { accountId: aed, amount: '20.00', paidAt: new Date().toISOString().slice(0, 10), method: 'Cash', idempotencyKey: `${run}-filters-${idA}` }, reviewer);
      expect(await ids({ paymentStatus: 'PARTIALLY_PAID' })).toEqual([tutorA]);
      expect(await ids({ paymentStatus: 'UNPAID' })).toEqual([]);
      expect(await ids({ paymentStatus: 'PAID' })).toEqual([]);

      expect(await payments.summary(range)).toEqual([{ currency: 'AED', statements: 2, inReview: '50.00', payable: '50.00', paid: '20.00', outstanding: '30.00' }]);
      expect(await payments.summary({ ...range, department: dept.id })).toEqual([{ currency: 'AED', statements: 1, inReview: '0.00', payable: '50.00', paid: '20.00', outstanding: '30.00' }]);

      const detail = await payments.get(idA);
      const line = detail.lines.find((l) => l.issue === 'NONE')!;
      expect(line).toMatchObject({ subject: 'Physics', grade: 'Grade 9', students: [{ businessId: `STU-${run}`, name: 'Ayaan Khan', attendance: 'PRESENT' }] });
      expect(line.verifiedAt).not.toBeNull();
      expect(line.verifiedByName).toEqual(expect.any(String));
      expect(line.updatedAt).not.toBeNull();
      expect(detail).toMatchObject({ tutorCode: code, tutorDepartment: dept.name });

      const options = await payments.filterOptions();
      expect(options.subjects).toEqual(expect.arrayContaining(['Physics', 'Chemistry']));
      expect(options.grades).toEqual(expect.arrayContaining(['Grade 9', 'Grade 10']));
      expect(options.departments).toContainEqual({ id: dept.id, name: dept.name });
    });
  });

  describe('database protection', () => {
    it('freezes a finalized statement and its lines, and never deletes either', async () => {
      const tutor = await newUser('tutor');
      await classFor(tutor, '2026-03-05');
      await payments.prepare({ period: '2026-03', tutorUserId: tutor }, preparer);
      const id = (await payments.list({ period: '2026-03' })).data.find((s) => s.tutorUserId === tutor)!.id;
      await payments.finalize(id, reviewer);
      const line = await prisma.tutorPaymentLine.findFirstOrThrow({ where: { statementId: id } });

      await expect(live(id).then((s) => prisma.tutorPaymentStatement.update({ where: { id: s.id }, data: { adjustmentAmount: 5, totalAmount: 55 } }))).rejects.toThrow(/finalized tutor payment statement/);
      await expect(prisma.tutorPaymentLine.update({ where: { id: line.id }, data: { amount: 999 } })).rejects.toThrow(/immutable/);
      await expect(prisma.tutorPaymentLine.update({ where: { id: line.id }, data: { active: false } })).rejects.toThrow(/frozen/);
      await expect(prisma.tutorPaymentLine.delete({ where: { id: line.id } })).rejects.toThrow(/cannot be deleted/);
      await expect(prisma.tutorPaymentStatement.delete({ where: { id } })).rejects.toThrow(/cannot be deleted/);
    });
  });
});
