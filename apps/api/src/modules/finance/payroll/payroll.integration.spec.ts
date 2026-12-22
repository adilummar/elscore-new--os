/**
 * Payroll integration tests against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 * Audit is stubbed (audit rows reference users). Every test uses its own month and its own employees, and
 * finds its entries by employee, because a run covers every employee that has salary terms.
 */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { IdGeneratorService } from '../../../common/id-generator/id-generator.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { EmployeeAttendanceService } from '../../attendance/employee-attendance.service';
import { AccountService } from '../cash-bank/account.service';
import { ExchangeRateService } from '../cash-bank/exchange-rate.service';
import { LedgerService } from '../cash-bank/ledger.service';
import { ExpenseService } from '../expenses/expense.service';

import { entryTotals, PayrollService } from './payroll.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Payroll (real database)', () => {
  jest.setTimeout(30_000);
  let prisma: PrismaService;
  let payroll: PayrollService;
  let expenses: ExpenseService;
  let accounts: AccountService;

  const run = Date.now().toString(36) + 'p';
  const baseYear = 2200 + (Date.now() % 4000);
  let monthNo = 0;
  const nextPeriod = () => `${baseYear}-${String(++monthNo).padStart(2, '0')}`;
  let hr: string;
  let approver: string;
  let preparer: string;
  let finalizer: string;
  let ceo: string;
  let department: string;
  let aed: string;
  let seq = 0;
  const TODAY = new Date().toISOString().slice(0, 10);

  const newUser = async (label: string) => (await prisma.user.create({ data: { email: `${label}-${run}-${++seq}@it.test`, passwordHash: 'x', status: 'ACTIVE' } })).id;

  const newEmployee = async (label: string, base = '8000.00', allowances = '1500.00', recurring = '200.00', currency: 'AED' | 'INR' = 'AED') => {
    const userId = await newUser(`emp-${label}`);
    const employee = await prisma.employee.create({ data: { businessId: `EMP-${run}-${++seq}`, userId, departmentId: department, firstName: label, lastName: 'Tester' } });
    await payroll.setTerms(employee.id, { currency, baseSalary: base, allowances, recurringDeductions: recurring, effectiveFrom: '2000-01-01' }, hr);
    return employee;
  };

  const entryOf = async (runId: string, employeeId: string) => (await payroll.getRun(runId)).entries.find((e) => e.employeeId === employeeId)!;

  const paidAdvance = async (employeeId: string, amount: string) => {
    const a = await payroll.requestAdvance({ employeeId, amount, currency: 'AED', reason: 'Medical' }, hr);
    await payroll.decideAdvance(a.id, true, undefined, approver);
    return payroll.payAdvance(a.id, { accountId: aed, paidAt: TODAY, idempotencyKey: `${run}-adv-${++seq}` }, finalizer);
  };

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
    payroll = new PayrollService(prisma, ids, audit, ledger, expenses, new EmployeeAttendanceService(prisma, audit));

    hr = await newUser('hr');
    approver = await newUser('approver');
    preparer = await newUser('preparer');
    finalizer = await newUser('finalizer');
    ceo = await newUser('ceo');
    const ceoRole = await prisma.role.upsert({ where: { code: 'CEO' }, create: { code: 'CEO', name: 'CEO' }, update: {} });
    await prisma.userRole.create({ data: { userId: ceo, roleId: ceoRole.id } });
    department = (await prisma.department.upsert({ where: { code: 'PAYROLL_IT' }, create: { code: 'PAYROLL_IT', name: 'Payroll test' }, update: {} })).id;
    aed = (await accounts.create({ name: `PAY ${run} AED`, type: 'BANK', currency: 'AED', openingBalance: '500000.00', openingBalanceDate: '2026-01-01' }, hr)).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('entryTotals', () => {
    const d = (v: string) => new (jest.requireActual('@prisma/client').Prisma.Decimal)(v);
    it('adds up the month and trims the advance recovery to what the pay can cover', () => {
      const base = { baseSalary: d('1000'), allowances: d('200'), recurringDeductions: d('100'), additions: d('50'), oneOffDeductions: d('0') };
      expect(entryTotals({ ...base, advanceRecovery: d('300') }).netPay.toFixed(2)).toBe('850.00');
      const trimmed = entryTotals({ ...base, advanceRecovery: d('5000') });
      expect(trimmed.advanceRecovery.toFixed(2)).toBe('1150.00');
      expect(trimmed.netPay.toFixed(2)).toBe('0.00');
      expect(() => entryTotals({ ...base, oneOffDeductions: d('2000'), advanceRecovery: d('0') })).toThrow(BadRequestException);
    });
  });

  describe('salary terms', () => {
    it('are set by HR as history, validated, and the current ones apply from their start month', async () => {
      const e = await newEmployee('Terms');
      await expect(payroll.setTerms(e.id, { currency: 'AED', baseSalary: '0', effectiveFrom: '2026-01-01' }, hr)).rejects.toBeInstanceOf(BadRequestException);
      await expect(payroll.setTerms(e.id, { currency: 'AED', baseSalary: '1000', recurringDeductions: '2000', effectiveFrom: '2026-01-01' }, hr)).rejects.toThrow(/more than the salary/);
      await expect(payroll.setTerms('nobody', { currency: 'AED', baseSalary: '1000', effectiveFrom: '2026-01-01' }, hr)).rejects.toBeInstanceOf(NotFoundException);

      await payroll.setTerms(e.id, { currency: 'AED', baseSalary: '9000.00', effectiveFrom: '2999-01-01', note: 'Promotion' }, hr);
      const row = (await payroll.listEmployees('Terms')).find((x) => x.id === e.id)!;
      expect(row.current?.baseSalary).toBe('8000.00');
      expect(row.upcoming?.baseSalary).toBe('9000.00');
      expect(await prisma.employeeSalaryTerms.count({ where: { employeeId: e.id } })).toBe(2);

      const terms = await prisma.employeeSalaryTerms.findFirstOrThrow({ where: { employeeId: e.id } });
      await expect(prisma.employeeSalaryTerms.update({ where: { id: terms.id }, data: { baseSalary: 1 } })).rejects.toThrow(/append-only/);
    });
  });

  describe('advances', () => {
    it('need a different approver, then Finance pays them out of an account without making a salary expense', async () => {
      const e = await newEmployee('Advance');
      const request = await payroll.requestAdvance({ employeeId: e.id, amount: '1000.00', currency: 'AED', reason: 'Rent deposit' }, hr);
      await expect(payroll.decideAdvance(request.id, true, undefined, hr)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(payroll.payAdvance(request.id, { accountId: aed, paidAt: TODAY, idempotencyKey: `${run}-early` }, finalizer)).rejects.toBeInstanceOf(ConflictException);

      await payroll.decideAdvance(request.id, true, 'OK', approver);
      await expect(payroll.decideAdvance(request.id, false, undefined, approver)).rejects.toBeInstanceOf(ConflictException);

      const before = Number((await accounts.get(aed)).balance);
      const paid = await payroll.payAdvance(request.id, { accountId: aed, paidAt: TODAY, idempotencyKey: `${run}-pay-${request.id}` }, finalizer);
      expect(paid.status).toBe('PAID');
      expect(Number((await accounts.get(aed)).balance)).toBe(before - 1000);
      const entry = await prisma.ledgerEntry.findUniqueOrThrow({ where: { id: paid.ledgerEntryId! } });
      expect(entry).toMatchObject({ sourceModule: 'SALARY_ADVANCE', direction: 'MONEY_OUT' });
      expect(await prisma.expense.count({ where: { description: { contains: request.businessId } } })).toBe(0);
      await expect(payroll.payAdvance(request.id, { accountId: aed, paidAt: TODAY, idempotencyKey: `${run}-again` }, finalizer)).rejects.toBeInstanceOf(ConflictException);

      const rejected = await payroll.requestAdvance({ employeeId: e.id, amount: '50.00', currency: 'AED', reason: 'No' }, hr);
      await payroll.decideAdvance(rejected.id, false, 'Not now', approver);
      await expect(prisma.salaryAdvance.update({ where: { id: rejected.id }, data: { status: 'APPROVED' } })).rejects.toThrow(/rejected advance/);
    });
  });

  describe('a payroll run', () => {
    it('builds entries from salary terms, takes back open advances, and lets one-off items change the net pay', async () => {
      const e = await newEmployee('Run');
      await paidAdvance(e.id, '1000.00');
      const period = nextPeriod();
      const created = await payroll.prepare(period, preparer);
      expect(created.status).toBe('PREPARING');
      let entry = await entryOf(created.id, e.id);
      // 8000 + 1500 - 200 recurring = 9300; the whole 1000 advance is taken back
      expect(entry).toMatchObject({ baseSalary: '8000.00', deductions: '200.00', advanceRecovery: '1000.00', netPay: '8300.00' });
      await expect(payroll.prepare(period, preparer)).rejects.toBeInstanceOf(ConflictException);

      entry = (await payroll.addItem(entry.id, { kind: 'ADDITION', label: 'Sales incentive', amount: '300.00' }, preparer))!;
      expect(entry).toMatchObject({ additions: '300.00', netPay: '8600.00' });
      entry = (await payroll.addItem(entry.id, { kind: 'DEDUCTION', label: 'Late penalty', amount: '100.00' }, preparer))!;
      expect(entry).toMatchObject({ deductions: '300.00', netPay: '8500.00' });
      await expect(payroll.addItem(entry.id, { kind: 'DEDUCTION', label: 'Huge', amount: '50000.00' }, preparer)).rejects.toThrow(/more than the pay/);

      entry = (await payroll.removeItem(entry.items.find((i) => i.label === 'Late penalty')!.id, preparer))!;
      expect(entry).toMatchObject({ deductions: '200.00', netPay: '8600.00' });

      entry = (await payroll.setRecovery(entry.id, '400.00', preparer))!;
      expect(entry).toMatchObject({ advanceRecovery: '400.00', netPay: '9200.00' });
      await expect(payroll.setRecovery(entry.id, '5000.00', preparer)).rejects.toThrow(/still open/);
    });

    it('needs the Department Head to approve variable pay before the run is finalized; turning it down takes it off', async () => {
      const e = await newEmployee('Variable', '5000.00', '0.00', '0.00');
      const period = nextPeriod();
      const created = await payroll.prepare(period, preparer);
      let entry = await entryOf(created.id, e.id);
      expect(entry.attendance).toMatchObject({ presentDays: 0, leaveDays: 0, unpaidLeaveDays: 0 });

      entry = (await payroll.addItem(entry.id, { kind: 'ADDITION', label: 'Overtime', amount: '400.00' }, preparer))!;
      entry = (await payroll.addItem(entry.id, { kind: 'ADDITION', label: 'Commission', amount: '250.00' }, preparer))!;
      entry = (await payroll.addItem(entry.id, { kind: 'DEDUCTION', label: 'Damage', amount: '50.00' }, preparer))!;
      expect(entry.items.map((i) => [i.label, i.approval])).toEqual([['Overtime', 'WAITING'], ['Commission', 'WAITING'], ['Damage', null]]);
      await payroll.submit(created.id, preparer);
      await expect(payroll.finalize(created.id, finalizer)).rejects.toThrow(/waiting for their Department Head's approval/);

      const overtime = entry.items.find((i) => i.label === 'Overtime')!.id;
      const commission = entry.items.find((i) => i.label === 'Commission')!.id;
      // Not a Head of this department, nor the person who added it
      await expect(payroll.decideItem(overtime, true, undefined, finalizer)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(payroll.decideItem(overtime, true, undefined, preparer)).rejects.toBeInstanceOf(ForbiddenException);
      expect((await payroll.pendingApprovals(ceo)).filter((a) => a.employee.number === e.businessId).map((a) => a.label)).toEqual(['Overtime', 'Commission']);
      expect(await payroll.pendingApprovals(finalizer)).toEqual([]);

      await payroll.decideItem(overtime, true, undefined, ceo);
      await expect(payroll.decideItem(overtime, true, undefined, ceo)).rejects.toBeInstanceOf(ConflictException);
      await expect(payroll.decideItem(commission, false, '  ', ceo)).rejects.toThrow(/Say why/);
      entry = (await payroll.decideItem(commission, false, 'No commission this month', ceo))!;
      // 5000 + 400 overtime - 50 damage; the commission is off the pay
      expect(entry).toMatchObject({ additions: '400.00', netPay: '5350.00' });
      expect(entry.items.map((i) => [i.label, i.approval])).toEqual([['Overtime', 'APPROVED'], ['Damage', null]]);
      const rejected = await prisma.payrollEntryItem.findUniqueOrThrow({ where: { id: commission } });
      expect(rejected).toMatchObject({ active: false, rejectedBy: ceo, rejectReason: 'No commission this month' });

      expect((await payroll.finalize(created.id, finalizer)).status).toBe('FINALIZED');
    });

    it('is finalized by someone else: one approved expense per employee, advance recovered, then paid through Expenses', async () => {
      const small = await newEmployee('Final');
      const big = await newEmployee('Big', '12000.00', '0.00', '0.00');
      await paidAdvance(small.id, '1000.00');
      const period = nextPeriod();
      const created = await payroll.prepare(period, preparer);
      await expect(payroll.finalize(created.id, finalizer)).rejects.toBeInstanceOf(ConflictException); // still being prepared
      expect((await payroll.submit(created.id, preparer)).status).toBe('PENDING_REVIEW');
      await expect(payroll.submit(created.id, preparer)).rejects.toBeInstanceOf(ConflictException);

      await expect(payroll.finalize(created.id, preparer)).rejects.toBeInstanceOf(ForbiddenException);
      const done = await payroll.finalize(created.id, finalizer);
      expect(done.status).toBe('FINALIZED');
      await expect(payroll.finalize(created.id, finalizer)).rejects.toBeInstanceOf(ConflictException);

      const smallEntry = await entryOf(created.id, small.id);
      expect(smallEntry.netPay).toBe('8300.00');
      const exp = await prisma.expense.findUniqueOrThrow({ where: { id: smallEntry.expense!.id } });
      expect(exp).toMatchObject({ category: 'SALARIES', department: 'HR', verification: 'VERIFIED', verifiedBy: finalizer, approvedBy: finalizer, createdBy: preparer });
      expect(exp.amount.toFixed(2)).toBe('8300.00');

      // A large salary is already approved by the finalizer, so it can be paid straight away, in parts
      const bigEntry = await entryOf(created.id, big.id);
      expect(bigEntry.expense).toMatchObject({ requiresApproval: false });
      const before = Number((await accounts.get(aed)).balance);
      await expenses.pay(bigEntry.expense!.id, { accountId: aed, amount: '5000.00', paidAt: TODAY, method: 'Bank transfer', idempotencyKey: `${run}-sal-${bigEntry.id}` }, finalizer);
      expect(Number((await accounts.get(aed)).balance)).toBe(before - 5000);
      expect((await entryOf(created.id, big.id)).expense?.paymentStatus).toBe('PARTIALLY_PAID');

      const advance = await prisma.salaryAdvance.findFirstOrThrow({ where: { employeeId: small.id } });
      expect(advance.recovered.toFixed(2)).toBe('1000.00');
      const slip = await payroll.payslip(smallEntry.id);
      expect(slip).toMatchObject({ netPay: '8300.00', advanceBalanceAfter: '0.00', paymentStatus: 'UNPAID' });
      expect(slip.deductions.map((d) => d.label)).toEqual(['Recurring deductions', 'Salary advance recovered']);

      // Finalized entries cannot be edited
      await expect(payroll.addItem(smallEntry.id, { kind: 'ADDITION', label: 'Late', amount: '1.00' }, preparer)).rejects.toBeInstanceOf(ConflictException);
      await expect(prisma.payrollEntry.update({ where: { id: smallEntry.id }, data: { netPay: 1, baseSalary: 1, allowances: 0, deductions: 0, recurringDeductions: 0, advanceRecovery: 0 } })).rejects.toThrow(/frozen/);
      await expect(prisma.advanceRecovery.deleteMany({ where: { entryId: smallEntry.id } })).rejects.toThrow(/append-only/);
    });

    it('can be sent back and sent for review again; a partly advance-covered month carries the rest forward', async () => {
      const e = await newEmployee('Carry', '1000.00', '0.00', '0.00');
      await paidAdvance(e.id, '1500.00'); // more than one month's pay
      const period = nextPeriod();
      const created = await payroll.prepare(period, preparer);
      const entry = await entryOf(created.id, e.id);
      expect(entry).toMatchObject({ advanceRecovery: '1000.00', netPay: '0.00', advanceOpen: '1500.00' });

      await payroll.submit(created.id, preparer);
      await payroll.returnRun(created.id, 'Check Carry', finalizer);
      await expect(payroll.finalize(created.id, finalizer)).rejects.toBeInstanceOf(ConflictException);
      expect((await payroll.resubmit(created.id, preparer)).status).toBe('PENDING_REVIEW');
      await payroll.finalize(created.id, finalizer);

      const done = await entryOf(created.id, e.id);
      expect(done.expense).toBeNull(); // nothing left to pay this month
      expect((await payroll.payslip(entry.id)).advanceBalanceAfter).toBe('500.00');
    });

    it('cancels a finalized run only while unpaid, cancelling its expenses and giving advance recoveries back', async () => {
      const e = await newEmployee('Cancel');
      await paidAdvance(e.id, '600.00');
      const period = nextPeriod();
      const created = await payroll.prepare(period, preparer);
      await payroll.submit(created.id, preparer);
      await payroll.finalize(created.id, finalizer);
      const entry = await entryOf(created.id, e.id);
      expect((await prisma.salaryAdvance.findFirstOrThrow({ where: { employeeId: e.id } })).recovered.toFixed(2)).toBe('600.00');

      // Someone pays a salary: cancelling is refused until that is reversed
      const paid = await expenses.pay(entry.expense!.id, { accountId: aed, amount: '10.00', paidAt: TODAY, method: 'Cash', idempotencyKey: `${run}-c-${entry.id}` }, finalizer);
      await expect(payroll.cancel(created.id, 'Wrong month', finalizer)).rejects.toThrow(/already paid/);
      await expenses.reversePayment(paid.id, 'Test', finalizer);

      const cancelled = await payroll.cancel(created.id, 'Wrong month', finalizer);
      expect(cancelled.status).toBe('CANCELLED');
      expect((await prisma.expense.findUniqueOrThrow({ where: { id: entry.expense!.id } })).cancelledAt).not.toBeNull();
      const advance = await prisma.salaryAdvance.findFirstOrThrow({ where: { employeeId: e.id } });
      expect(advance.recovered.toFixed(2)).toBe('0.00');

      // The month can be prepared again afterwards
      await expect(payroll.prepare(period, preparer)).resolves.toBeDefined();
    });
  });

  describe('pay records, run payment status and salary history', () => {
    it('filters records by month, employee, department and status, totals them, and keeps a full history', async () => {
      const dept = await prisma.department.create({ data: { code: `PR${run}`, name: `Records ${run}` } });
      const userId = await newUser('emp-rec');
      const e = await prisma.employee.create({ data: { businessId: `EMP-R${run}`, userId, departmentId: dept.id, firstName: 'Rania', lastName: `Records${run}` } });
      await payroll.setTerms(e.id, { currency: 'AED', baseSalary: '4000.00', effectiveFrom: '2000-01-01' }, hr);

      // An advance paid with its reference, recovered in the first month
      const adv = await payroll.requestAdvance({ employeeId: e.id, amount: '500.00', currency: 'AED', reason: 'School fees' }, hr);
      await payroll.decideAdvance(adv.id, true, undefined, approver);
      const paidAdv = await payroll.payAdvance(adv.id, { accountId: aed, paidAt: TODAY, method: 'Bank transfer', reference: 'TRX-ADV-1', idempotencyKey: `${run}-recadv` }, finalizer);
      expect(paidAdv).toMatchObject({ paymentMethod: 'Bank transfer', paymentReference: 'TRX-ADV-1' });

      const first = nextPeriod();
      const second = nextPeriod();
      const r1 = await payroll.prepare(first, preparer);
      await payroll.submit(r1.id, preparer);
      await payroll.finalize(r1.id, finalizer);
      const r2 = await payroll.prepare(second, preparer); // left in Preparing

      const periods = async (q: Parameters<PayrollService['listRecords']>[0]) => (await payroll.listRecords({ department: dept.id, ...q })).data.map((r) => r.period);
      expect(await periods({})).toEqual([second, first]);
      expect(await periods({ periodFrom: second })).toEqual([second]);
      expect(await periods({ status: 'PREPARING' })).toEqual([second]);
      expect((await payroll.listRecords({ search: `EMP-R${run}` })).data.map((r) => r.employeeId)).toEqual([e.id, e.id]);
      expect(await periods({ search: `rania records${run}`, periodTo: first })).toEqual([first]);
      expect(await periods({ paymentStatus: 'UNPAID' })).toEqual([first]);

      const r1Entry = await entryOf(r1.id, e.id);
      expect(r1Entry.netPay).toBe('3500.00');
      await expenses.pay(r1Entry.expense!.id, { accountId: aed, amount: '1000.00', paidAt: TODAY, method: 'Bank transfer', reference: 'TRX-SAL-1', idempotencyKey: `${run}-recpay` }, finalizer);
      expect(await periods({ paymentStatus: 'PARTIALLY_PAID' })).toEqual([first]);
      expect(await periods({ paymentStatus: 'UNPAID' })).toEqual([]);

      const page = await payroll.listRecords({ department: dept.id, periodTo: first });
      expect(page.data[0]).toMatchObject({
        employeeName: `Rania Records${run}`,
        department: dept.name,
        gross: '4000.00',
        advanceRecovery: '500.00',
        netPay: '3500.00',
        paid: '1000.00',
        remaining: '2500.00',
        paymentStatus: 'PARTIALLY_PAID',
      });
      expect(page.totals).toEqual([{ currency: 'AED', netPay: '3500.00', paid: '1000.00', outstanding: '2500.00' }]);

      // The run shows its own payment status
      expect((await payroll.getRun(r1.id)).payment?.status).toBe('PARTIALLY_PAID');
      expect((await payroll.getRun(r2.id)).payment).toBeNull();
      expect((await payroll.recordFilterOptions()).departments).toContainEqual({ id: dept.id, name: dept.name });

      const history = await payroll.employeeHistory(e.id);
      expect(history).toMatchObject({ businessId: `EMP-R${run}`, department: dept.name });
      expect(history.terms).toHaveLength(1);
      expect(history.payroll.map((p) => [p.period, p.runStatus, p.paymentStatus])).toEqual([
        [second, 'PREPARING', 'NOT_FINAL'],
        [first, 'FINALIZED', 'PARTIALLY_PAID'],
      ]);
      expect(history.payroll[1].payments).toEqual([{ paidAt: expect.any(Date), amount: '1000.00', method: 'Bank transfer', reference: 'TRX-SAL-1' }]);
      expect(history.advances[0]).toMatchObject({ paymentReference: 'TRX-ADV-1', recovered: '500.00', outstanding: '0.00', recoveries: [{ period: first, amount: '500.00' }] });
      await expect(payroll.employeeHistory('00000000-0000-0000-0000-000000000000')).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
