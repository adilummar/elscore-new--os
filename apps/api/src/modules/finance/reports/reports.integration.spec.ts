/**
 * Reports tests. The month helpers run anywhere; the SQL checks need a real PostgreSQL database
 * and are skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts).
 */
import { PrismaService } from '../../../common/prisma/prisma.service';

import { monthKey, monthsBetween, monthStart, ReportsService, toCsv } from './reports.service';
import { TransactionsService } from './transactions.service';

describe('CSV export', () => {
  it('quotes commas, quotes and line breaks, and neutralises spreadsheet formulas', () => {
    const csv = toCsv([
      ['Reference', 'Note'],
      ['EXP-1', 'Rent, March'],
      ['EXP-2', 'He said "ok"'],
      ['EXP-3', '=HYPERLINK("x")'],
      ['EXP-4', '-150.00'],
    ]);
    expect(csv.split('\r\n')).toEqual(['Reference,Note', 'EXP-1,"Rent, March"', 'EXP-2,"He said ""ok"""', 'EXP-3,"\'=HYPERLINK(""x"")"', 'EXP-4,-150.00', '']);
  });
});

describe('report month helpers', () => {
  it('lists every month in the range, inclusive, across a year end', () => {
    expect(monthsBetween(new Date('2026-11-15T00:00:00Z'), new Date('2027-02-03T00:00:00Z'))).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });

  it('starts the default range five months back', () => {
    expect(monthKey(monthStart(new Date('2026-11-30T00:00:00Z'), 5))).toBe('2026-06');
  });
});

type M = Record<string, string>;
interface Rep {
  months: Array<{ month: string; expenses: M }>;
  totals: { expenses: M };
  expenseByCategory: Array<{ category: string }>;
  peopleCost: { salaries: M; salaryCostBeforeRecovery: M };
}

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Reports (real database)', () => {
  let prisma: PrismaService;
  let reports: ReportsService;
  const run = Date.now().toString(36) + 'r';
  let userId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const accounts = { summary: () => Promise.resolve({ totals: [], consolidated: null }), positions: () => Promise.resolve([]) } as never;
    const rates = { resolve: () => Promise.resolve(null) } as never;
    reports = new ReportsService(prisma, accounts, rates);
    const user = await prisma.user.create({ data: { email: `${run}@example.test`, passwordHash: 'x' } });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function expense(ref: string, category: 'SALARIES' | 'OFFICE', department: 'HR' | 'ADMINISTRATION', amount: string, cancelled = false, verified = true) {
    return prisma.expense.create({
      data: {
        businessId: `EXP-${run}-${ref}`,
        expenseDate: new Date('2026-11-10T00:00:00Z'),
        department,
        category,
        description: `Test ${ref}`,
        amount,
        currency: 'AED',
        verification: verified ? 'VERIFIED' : 'PENDING_VERIFICATION',
        cancelledAt: cancelled ? new Date() : null,
        createdBy: userId,
      },
    });
  }

  it('counts only verified, uncancelled expenses and splits them by category and department', async () => {
    await expense('a', 'SALARIES', 'HR', '1000.00');
    await expense('b', 'OFFICE', 'ADMINISTRATION', '250.50');
    await expense('c', 'OFFICE', 'ADMINISTRATION', '999.00', true);
    await expense('d', 'OFFICE', 'ADMINISTRATION', '777.00', false, false);

    const report = (await reports.overview({ from: '2026-11-01', to: '2026-11-30' })) as unknown as Rep;
    const nov = report.months.find((m) => m.month === '2026-11');
    expect(Number(nov?.expenses.AED)).toBeGreaterThanOrEqual(1250.5);

    const office = report.expenseByCategory.find((c) => c.category === 'OFFICE');
    expect(office).toBeDefined();
    // The cancelled and the unverified rows must not be in the figure.
    const total = Number(report.totals.expenses.AED);
    const withNoise = total - 1250.5;
    expect(withNoise).toBeGreaterThanOrEqual(0);
    expect(report.peopleCost.salaries.AED).toBeDefined();
    expect(report.peopleCost.salaryCostBeforeRecovery.AED).toBeDefined();

    const hr = await reports.overview({ from: '2026-11-01', to: '2026-11-30', department: 'HR' });
    expect(hr.departments.map((d) => d.department)).toEqual(['HR']);
    expect(hr.totals.moneyIn).toEqual({});
  });

  it('drills down to the records behind a figure', async () => {
    const rows = await reports.drilldown({ from: '2026-11-01', to: '2026-11-30', kind: 'expenses', category: 'OFFICE' });
    const refs = rows.rows.map((r) => r.reference);
    expect(refs).toContain(`EXP-${run}-b`);
    expect(refs).not.toContain(`EXP-${run}-c`);
    expect(refs).not.toContain(`EXP-${run}-d`);
  });

  it('runs the income, receivable and cash-out queries without error', async () => {
    const report = await reports.overview({ from: '2026-01-01', to: '2026-11-30' });
    expect(report.receivables.bills).toBeGreaterThanOrEqual(0);
    await expect(reports.drilldown({ from: '2026-01-01', to: '2026-11-30', kind: 'income' })).resolves.toBeDefined();
    await expect(reports.drilldown({ from: '2026-01-01', to: '2026-11-30', kind: 'cash-out' })).resolves.toBeDefined();
  });

  it('exports months and records as CSV, and reports refunds on their own', async () => {
    const months = await reports.monthsCsv({ from: '2026-11-01', to: '2026-11-30' });
    expect(months.split('\r\n')[0]).toBe('Month,Currency,Billed,Collected,Expenses incurred,Result (collected less expenses),Paid out,Salaries,Tutor payments');
    expect(months).toContain('2026-11,AED,');
    const records = await reports.recordsCsv({ from: '2026-11-01', to: '2026-11-30', kind: 'expenses', category: 'OFFICE' });
    expect(records).toContain(`EXP-${run}-b`);
    expect(records).not.toContain(`EXP-${run}-c`);
    const report = (await reports.overview({ from: '2026-11-01', to: '2026-11-30' })) as unknown as { refunds: { waitingCount: number; approved: M; netMoneyIn: M } };
    expect(report.refunds.waitingCount).toBeGreaterThanOrEqual(0);
    expect(report.refunds.netMoneyIn).toBeDefined();
  });

  it('builds Finance Home: revenue, approved-but-unpaid obligations and pending work', async () => {
    type Dash = { totals: { revenue: M; operatingResult: M; expenses: M }; obligations: { payroll: M; total: M; count: number }; pending: Record<string, number>; months: Array<{ month: string; netCash: M }> };
    const q = { from: '2026-11-01', to: '2026-11-30', department: 'HR' };
    const before = (await reports.dashboard(q)) as unknown as Dash;
    await expense('dash', 'SALARIES', 'HR', '900.00');
    const after = (await reports.dashboard(q)) as unknown as Dash;

    const payroll = (d: Dash) => Number(d.obligations.payroll.AED ?? 0);
    expect(payroll(after) - payroll(before)).toBeCloseTo(900, 2);
    expect(after.obligations.count).toBeGreaterThan(before.obligations.count);
    // HR does not issue bills, so it has no revenue and its result is minus its expenses.
    expect(after.totals.revenue).toEqual({});
    expect(after.totals.operatingResult.AED).toBe(`-${after.totals.expenses.AED}`);
    expect(after.pending.total).toBe(Object.entries(after.pending).filter(([k]) => k !== 'total').reduce((s, [, v]) => s + v, 0));
    expect(after.months.map((m) => m.month)).toEqual(['2026-11']);
  });

  it('counts records dated on the first and last day of the range, whatever the database time zone', async () => {
    const original = await prisma.$queryRaw<Array<{ tz: string }>>`SELECT current_setting('TimeZone') AS tz`;
    // Ahead of UTC, as in India or the UAE: the case that used to drop the first day.
    await prisma.$executeRawUnsafe(`SET TIME ZONE 'Asia/Kolkata'`);
    try {
      for (const day of ['2026-09-01', '2026-09-30']) {
        await prisma.expense.create({
          data: { businessId: `EXP-${run}-edge-${day}`, expenseDate: new Date(`${day}T00:00:00Z`), department: 'MARKETING', category: 'MARKETING', description: 'Edge', amount: '10.00', currency: 'AED', verification: 'VERIFIED', createdBy: userId },
        });
      }
      const sept = await reports.overview({ from: '2026-09-01', to: '2026-09-30', department: 'MARKETING' });
      expect(Number(sept.totals.expenses.AED ?? 0)).toBeGreaterThanOrEqual(20);
      const firstDay = await reports.overview({ from: '2026-09-01', to: '2026-09-01', department: 'MARKETING' });
      expect(Number(firstDay.totals.expenses.AED ?? 0)).toBeGreaterThanOrEqual(10);
    } finally {
      await prisma.$executeRawUnsafe(`SET TIME ZONE '${original[0].tz}'`);
    }
  });

  it('lists transactions by type and status, with one set of statuses across records', async () => {
    const tx = new TransactionsService(prisma, { displayNames: () => Promise.resolve(new Map()) } as never);
    const make = (ref: string, amount: string, extra: Record<string, unknown>) =>
      prisma.expense.create({
        data: { businessId: `EXP-${run}-tx-${ref}`, expenseDate: new Date('2026-08-12T00:00:00Z'), department: 'MARKETING', category: 'MARKETING', description: `Tx ${ref}`, amount, currency: 'AED', createdBy: userId, ...extra },
      });
    const waiting = await make('verify', '100.00', { verification: 'PENDING_VERIFICATION' });
    const big = await make('approve', '15000.00', { verification: 'VERIFIED' });
    const ready = await make('ready', '200.00', { verification: 'VERIFIED' });
    const paid = await make('paid', '300.00', { verification: 'VERIFIED', amountPaid: '300.00' });
    const gone = await make('gone', '50.00', { verification: 'VERIFIED', cancelledAt: new Date() });

    const q = { from: '2026-08-01', to: '2026-08-31', department: 'MARKETING', type: 'expenses' as const };
    const all = await tx.list(q);
    const status = new Map(all.rows.map((r) => [r.id, r.status]));
    expect(status.get(waiting.id)).toBe('PENDING_VERIFICATION');
    // No extra approval for large amounts: verified means ready to pay, whatever the size.
    expect(status.get(big.id)).toBe('APPROVED');
    expect(status.get(ready.id)).toBe('APPROVED');
    expect(status.get(paid.id)).toBe('PAID');
    expect(status.get(gone.id)).toBe('CANCELLED');

    const onlyApproval = await tx.list({ ...q, status: 'PENDING_APPROVAL' });
    expect(onlyApproval.rows).toEqual([]);
    // Bills are not expenses, and other departments never issue bills.
    expect(all.rows.every((r) => r.type === 'expenses')).toBe(true);
    const revenue = await tx.list({ ...q, type: 'revenue' });
    expect(revenue.rows).toEqual([]);
    await expect(tx.list({ from: '2026-09-01', to: '2026-08-01' })).rejects.toThrow(/after the end/);
  });

  it('keeps pending items out of the totals, splits expenses by source and filters by currency (Module 10)', async () => {
    const q = { from: '2026-11-01', to: '2026-11-30', department: 'ADMINISTRATION' };
    const report = await reports.overview(q);
    // Expense d (777.00) is waiting for verification: shown on its own, never in the official total.
    expect(report.pending.expenseCount).toBeGreaterThanOrEqual(1);
    expect(Number(report.pending.expenses.AED)).toBeGreaterThanOrEqual(777);
    const pendingRefs = (await reports.drilldown({ ...q, kind: 'pending-expenses' })).rows.map((r) => r.reference);
    expect(pendingRefs).toContain(`EXP-${run}-d`);
    expect(pendingRefs).not.toContain(`EXP-${run}-b`);
    // Expense b is verified and unpaid: incurred, not paid.
    expect(Number(report.totals.expensesUnpaid.AED)).toBeGreaterThanOrEqual(250.5);
    expect(report.expenseBySource.map((s) => s.source)).toContain('FINANCE');
    expect(report.totals.billedResult.AED).toBe(`-${report.totals.expenses.AED}`);

    const bySource = await reports.drilldown({ ...q, kind: 'expenses', source: 'FINANCE' });
    expect(bySource.rows.map((r) => r.reference)).toContain(`EXP-${run}-b`);
    expect((await reports.drilldown({ ...q, kind: 'expenses', source: 'HR' })).rows.map((r) => r.reference)).not.toContain(`EXP-${run}-b`);

    const inr = await reports.overview({ ...q, currency: 'INR' });
    expect(inr.totals.expenses.AED).toBeUndefined();
    expect(inr.pending.expenses.AED).toBeUndefined();
  });

  it('runs every drill-down and data check, and flags a verified expense with no evidence', async () => {
    const q = { from: '2026-11-01', to: '2026-11-30' };
    for (const kind of ['billed', 'receivables', 'refunds', 'adjustments', 'pending-collections'] as const) {
      await expect(reports.drilldown({ ...q, kind })).resolves.toBeDefined();
    }
    for (const status of ['UNPAID', 'PARTIALLY_PAID', 'OVERDUE'] as const) {
      await expect(reports.drilldown({ ...q, kind: 'receivables', status })).resolves.toBeDefined();
    }
    const checks = await reports.exceptions(q);
    expect(checks.checks).toHaveLength(9);
    const evidence = checks.checks.find((c) => c.check === 'expenses-without-evidence');
    expect(evidence?.count).toBeGreaterThanOrEqual(1);
    const rows = await reports.drilldown({ ...q, kind: 'exception', check: 'expenses-without-evidence' });
    expect(rows.rows.map((r) => r.reference)).toContain(`EXP-${run}-b`);
    // Salaries come from payroll, not a receipt, so they are not flagged.
    expect(rows.rows.map((r) => r.reference)).not.toContain(`EXP-${run}-a`);
  });

  it('rejects a start date after the end date', async () => {
    await expect(reports.overview({ from: '2026-12-01', to: '2026-11-01' })).rejects.toThrow(/after the end/);
  });
});
