import { BadRequestException, Injectable } from '@nestjs/common';
import { Currency, Prisma } from '@prisma/client';

import { PrismaService } from '../../../common/prisma/prisma.service';
import { businessToday } from '../business-day';
import { AccountService } from '../cash-bank/account.service';
import { ExchangeRateService } from '../cash-bank/exchange-rate.service';
import { needsApproval } from '../expenses/expense.util';

import { DrilldownQueryDto, EXCEPTION_CHECKS, ExceptionCheck, ReportQueryDto } from './dto/reports.dto';

type Money = Record<string, string>;

const ISO = /^\d{4}-\d{2}-\d{2}/;
const DAY_MS = 86400000;

/** First day of the month `back` months before `d`, in UTC. */
export function monthStart(d: Date, back = 0): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1));
}

export function monthKey(d: Date): string {
  return d.toISOString().slice(0, 7);
}

/** Every month key from the month of `from` to the month of `to`, inclusive (at most 60). */
export function monthsBetween(from: Date, to: Date): string[] {
  const keys: string[] = [];
  let cursor = monthStart(from);
  const last = monthStart(to);
  while (cursor <= last && keys.length < 60) {
    keys.push(monthKey(cursor));
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  return keys;
}

const none = (): Money => ({});

const add = (m: Money, cur: string, v: Prisma.Decimal | number | string) => {
  m[cur] = new Prisma.Decimal(m[cur] ?? 0).add(v).toFixed(2);
};

const minus = (a: Money, b: Money): Money => {
  const out: Money = {};
  for (const c of new Set([...Object.keys(a), ...Object.keys(b)])) out[c] = new Prisma.Decimal(a[c] ?? 0).sub(b[c] ?? 0).toFixed(2);
  return out;
};

const today = () => businessToday();

/** One row behind a figure. Exceptions may have no amount. */
export interface ReportRow {
  id: string;
  reference: string;
  date: Date | string;
  title: string;
  detail: string;
  department: string | null;
  amount: string | null;
  currency: Currency | null;
  status?: string;
  href: string;
}

/** What each data check looks for, in words Finance uses. */
const CHECKS: Record<ExceptionCheck, { label: string; help: string }> = {
  'missing-rate': { label: 'Exchange rate missing or old', help: 'Totals converted into one currency leave money out, or use an old rate, until a current rate is entered.' },
  'stale-submissions': { label: 'Payments waiting more than 3 days', help: 'Submitted payments still not verified, so they are not in collections yet.' },
  'unreconciled-accounts': { label: 'Bank accounts not reconciled for last month', help: 'No closed bank statement covers the end of last month.' },
  'reconciliation-differences': { label: 'Entries marked Difference', help: 'Account entries that did not agree with the bank statement.' },
  'bills-without-department': { label: 'Bills without a department', help: 'Their income cannot be shown in the department summary.' },
  'overpaid-bills': { label: 'Overpaid bills', help: 'More was collected than the bill total.' },
  'expenses-without-evidence': { label: 'Verified expenses without evidence', help: 'Counted in totals, but no receipt or invoice is attached.' },
  'payments-without-reference': { label: 'Non-cash payments without a reference', help: 'Paid out by bank or card with no transaction reference to trace it.' },
  'old-unpaid-expenses': { label: 'Expenses unpaid after 30 days', help: 'Verified expenses older than 30 days with money still to pay.' },
};

/**
 * Read-only reports. Money is never converted unless a reporting currency is asked for, and then
 * every conversion shows the rate and the date it came from. Official totals count only verified
 * records: posted collections, verified (not cancelled) expenses, posted payments. Pending items
 * are returned separately and never added in.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountService,
    private readonly rates: ExchangeRateService,
  ) {}

  private range(q: ReportQueryDto) {
    for (const v of [q.from, q.to]) if (v && !ISO.test(v)) throw new BadRequestException('Dates must look like 2026-11-30');
    const to = q.to ? new Date(`${q.to.slice(0, 10)}T00:00:00Z`) : today();
    const from = q.from ? new Date(`${q.from.slice(0, 10)}T00:00:00Z`) : monthStart(to, 5);
    if (from > to) throw new BadRequestException('The start date is after the end date');
    return { from, to };
  }

  /** Only Sales and Academics own bills; any other department filter means no income. */
  private billDepartment(dep?: string) {
    return dep === 'SALES' || dep === 'ACADEMICS' ? dep : undefined;
  }

  async overview(q: ReportQueryDto) {
    const { from, to } = this.range(q);
    const months = monthsBetween(from, to);
    const dep = q.department ?? null;
    const billDep = this.billDepartment(q.department) ?? null;
    const incomeAllowed = !dep || !!billDep;
    const dayAfter = new Date(to.getTime() + DAY_MS);
    const acct = q.accountId ?? null;
    const cur = q.currency ?? null;
    const cat = q.category ?? null;
    const src = q.source ?? null;
    // Date columns are compared as calendar days. Comparing them with a UTC timestamp would shift the
    // first day out of the range whenever the database runs in a time zone ahead of UTC.
    const fromDay = from.toISOString().slice(0, 10);
    const toDay = to.toISOString().slice(0, 10);

    const [collected, accrued, paid, outstanding, recovered, cash, refundRows, refundPaid] = await Promise.all([
      incomeAllowed
        ? this.prisma.$queryRaw<Array<{ month: string; department: string | null; currency: Currency; amount: Prisma.Decimal }>>`
            SELECT to_char(c.collected_at, 'YYYY-MM') AS month, i.source_department::text AS department, c.currency, SUM(c.amount) AS amount
            FROM collections c JOIN invoices i ON i.id = c.invoice_id
            WHERE c.status = 'POSTED' AND c.collected_at BETWEEN ${fromDay}::date AND ${toDay}::date
              AND (${acct}::text IS NULL OR c.account_id::text = ${acct})
              AND (${cur}::text IS NULL OR c.currency::text = ${cur})
              AND (${billDep}::text IS NULL OR i.source_department::text = ${billDep})
            GROUP BY 1, 2, 3`
        : Promise.resolve([]),
      this.prisma.$queryRaw<Array<{ month: string; currency: Currency; category: string; department: string; source: string; amount: Prisma.Decimal; unpaid: Prisma.Decimal }>>`
        SELECT to_char(e.expense_date, 'YYYY-MM') AS month, e.currency, e.category::text AS category, e.department::text AS department,
               e.source_module::text AS source, SUM(e.amount) AS amount, SUM(GREATEST(e.amount - e.amount_paid, 0)) AS unpaid
        FROM expenses e
        WHERE e.verification = 'VERIFIED' AND e.cancelled_at IS NULL AND e.expense_date BETWEEN ${fromDay}::date AND ${toDay}::date
          AND (${dep}::text IS NULL OR e.department::text = ${dep})
          AND (${cur}::text IS NULL OR e.currency::text = ${cur})
          AND (${cat}::text IS NULL OR e.category::text = ${cat})
          AND (${src}::text IS NULL OR e.source_module::text = ${src})
        GROUP BY 1, 2, 3, 4, 5`,
      this.prisma.$queryRaw<Array<{ month: string; currency: Currency; amount: Prisma.Decimal }>>`
        SELECT to_char(p.paid_at, 'YYYY-MM') AS month, p.currency, SUM(p.amount) AS amount
        FROM expense_payments p JOIN expenses e ON e.id = p.expense_id
        WHERE p.status = 'POSTED' AND p.paid_at BETWEEN ${fromDay}::date AND ${toDay}::date
          AND (${acct}::text IS NULL OR p.account_id::text = ${acct})
          AND (${dep}::text IS NULL OR e.department::text = ${dep})
          AND (${cur}::text IS NULL OR p.currency::text = ${cur})
          AND (${cat}::text IS NULL OR e.category::text = ${cat})
          AND (${src}::text IS NULL OR e.source_module::text = ${src})
        GROUP BY 1, 2`,
      incomeAllowed
        ? this.prisma.$queryRaw<
            Array<{ department: string | null; currency: Currency; outstanding: Prisma.Decimal; overdue: Prisma.Decimal; unpaid: Prisma.Decimal; partial: Prisma.Decimal; n: bigint; n_unpaid: bigint; n_partial: bigint; n_overdue: bigint }>
          >`
            SELECT i.source_department::text AS department, i.currency,
                   SUM(i.total - i.amount_paid) AS outstanding,
                   SUM(CASE WHEN i.due_date < CURRENT_DATE THEN i.total - i.amount_paid ELSE 0 END) AS overdue,
                   SUM(CASE WHEN i.amount_paid = 0 THEN i.total ELSE 0 END) AS unpaid,
                   SUM(CASE WHEN i.amount_paid > 0 THEN i.total - i.amount_paid ELSE 0 END) AS partial,
                   COUNT(*) AS n,
                   COUNT(*) FILTER (WHERE i.amount_paid = 0) AS n_unpaid,
                   COUNT(*) FILTER (WHERE i.amount_paid > 0) AS n_partial,
                   COUNT(*) FILTER (WHERE i.due_date < CURRENT_DATE) AS n_overdue
            FROM invoices i
            WHERE i.status IN ('ISSUED', 'PARTIALLY_PAID') AND i.total > i.amount_paid
              AND (${cur}::text IS NULL OR i.currency::text = ${cur})
              AND (${billDep}::text IS NULL OR i.source_department::text = ${billDep})
            GROUP BY 1, 2`
        : Promise.resolve([]),
      this.prisma.$queryRaw<Array<{ month: string; currency: Currency; amount: Prisma.Decimal }>>`
        SELECT to_char(r.created_at, 'YYYY-MM') AS month, e.currency, SUM(r.amount) AS amount
        FROM advance_recoveries r JOIN payroll_entries e ON e.id = r.entry_id JOIN payroll_runs pr ON pr.id = e.run_id
        WHERE pr.status = 'FINALIZED' AND r.created_at >= ${from} AND r.created_at < ${dayAfter}
          AND (${cur}::text IS NULL OR e.currency::text = ${cur})
        GROUP BY 1, 2`,
      this.accounts.summary({ asOf: to.toISOString(), reportingCurrency: q.reportingCurrency }),
      // Refunds: waiting ones whenever they were asked for; decided ones by the day they were decided.
      incomeAllowed
        ? this.prisma.$queryRaw<Array<{ status: string; currency: Currency; amount: Prisma.Decimal; n: bigint }>>`
            SELECT r.status::text AS status, r.currency, SUM(r.amount) AS amount, COUNT(*) AS n
            FROM collection_refunds r JOIN collections c ON c.id = r.collection_id JOIN invoices i ON i.id = c.invoice_id
            WHERE (r.status = 'REQUESTED' OR (r.decided_at >= ${from} AND r.decided_at < ${dayAfter}))
              AND (${cur}::text IS NULL OR r.currency::text = ${cur})
              AND (${billDep}::text IS NULL OR i.source_department::text = ${billDep})
            GROUP BY 1, 2`
        : Promise.resolve([]),
      incomeAllowed
        ? this.prisma.$queryRaw<Array<{ currency: Currency; amount: Prisma.Decimal }>>`
            SELECT p.currency, SUM(p.amount) AS amount
            FROM expense_payments p JOIN collection_refunds r ON r.expense_id = p.expense_id
              JOIN collections c ON c.id = r.collection_id JOIN invoices i ON i.id = c.invoice_id
            WHERE p.status = 'POSTED' AND p.paid_at BETWEEN ${fromDay}::date AND ${toDay}::date
              AND (${cur}::text IS NULL OR p.currency::text = ${cur})
              AND (${billDep}::text IS NULL OR i.source_department::text = ${billDep})
            GROUP BY 1`
        : Promise.resolve([]),
    ]);

    const [billed, pendingCollections, pendingExpenses, corrections, positions] = await Promise.all([
      // Billed: the value of bills issued in the period, paid or not.
      incomeAllowed
        ? this.prisma.$queryRaw<Array<{ month: string; currency: Currency; amount: Prisma.Decimal }>>`
            SELECT to_char(i.issued_at, 'YYYY-MM') AS month, i.currency, SUM(i.total) AS amount
            FROM invoices i
            WHERE i.status NOT IN ('DRAFT', 'VOIDED') AND i.issued_at >= ${from} AND i.issued_at < ${dayAfter}
              AND (${cur}::text IS NULL OR i.currency::text = ${cur})
              AND (${billDep}::text IS NULL OR i.source_department::text = ${billDep})
            GROUP BY 1, 2`
        : Promise.resolve([]),
      // Pending, shown beside the official totals and never added in.
      incomeAllowed
        ? this.prisma.$queryRaw<Array<{ currency: Currency; amount: Prisma.Decimal; n: bigint }>>`
            SELECT s.currency, SUM(s.amount_received) AS amount, COUNT(*) AS n
            FROM payment_submissions s JOIN invoices i ON i.id = s.invoice_id
            WHERE s.verification = 'PENDING_VERIFICATION' AND s.payment_date BETWEEN ${fromDay}::date AND ${toDay}::date
              AND (${cur}::text IS NULL OR s.currency::text = ${cur})
              AND (${billDep}::text IS NULL OR i.source_department::text = ${billDep})
            GROUP BY 1`
        : Promise.resolve([]),
      this.prisma.$queryRaw<Array<{ currency: Currency; amount: Prisma.Decimal; n: bigint }>>`
        SELECT e.currency, SUM(e.amount) AS amount, COUNT(*) AS n
        FROM expenses e
        WHERE e.verification = 'PENDING_VERIFICATION' AND e.cancelled_at IS NULL AND e.expense_date BETWEEN ${fromDay}::date AND ${toDay}::date
          AND (${dep}::text IS NULL OR e.department::text = ${dep})
          AND (${cur}::text IS NULL OR e.currency::text = ${cur})
          AND (${cat}::text IS NULL OR e.category::text = ${cat})
          AND (${src}::text IS NULL OR e.source_module::text = ${src})
        GROUP BY 1`,
      // Reversals and reconciliation adjustments, from the account ledger. Not split by department.
      this.prisma.$queryRaw<Array<{ kind: string; source: string; direction: string; currency: Currency; amount: Prisma.Decimal; n: bigint }>>`
        SELECT CASE WHEN l.reverses_entry_id IS NOT NULL THEN 'REVERSAL' ELSE 'ADJUSTMENT' END AS kind,
               COALESCE(o.source_module, l.source_module)::text AS source, l.direction::text AS direction, l.currency,
               SUM(l.amount) AS amount, COUNT(*) AS n
        FROM ledger_entries l LEFT JOIN ledger_entries o ON o.id = l.reverses_entry_id
        WHERE (l.reverses_entry_id IS NOT NULL OR l.source_module = 'ADJUSTMENT')
          AND l.entry_date BETWEEN ${fromDay}::date AND ${toDay}::date
          AND (${acct}::text IS NULL OR l.account_id::text = ${acct})
          AND (${cur}::text IS NULL OR l.currency::text = ${cur})
        GROUP BY 1, 2, 3, 4`,
      this.accounts.positions(to),
    ]);

    const series = months.map((month) => ({
      month,
      billed: none(),
      moneyIn: none(),
      expenses: none(),
      cashPaid: none(),
      salaries: none(),
      tutors: none(),
      advanceRecovered: none(),
    }));
    const at = (month: string) => series.find((s) => s.month === month);
    for (const r of billed) {
      const s = at(r.month);
      if (s) add(s.billed, r.currency, r.amount);
    }
    for (const r of collected) {
      const s = at(r.month);
      if (s) add(s.moneyIn, r.currency, r.amount);
    }
    for (const r of accrued) {
      const s = at(r.month);
      if (!s) continue;
      add(s.expenses, r.currency, r.amount);
      if (r.category === 'SALARIES') add(s.salaries, r.currency, r.amount);
      if (r.category === 'TUTOR_PAYMENTS') add(s.tutors, r.currency, r.amount);
    }
    for (const r of paid) {
      const s = at(r.month);
      if (s) add(s.cashPaid, r.currency, r.amount);
    }
    for (const r of recovered) {
      const s = at(r.month);
      if (s) add(s.advanceRecovered, r.currency, r.amount);
    }

    const totals = { billed: {} as Money, moneyIn: {} as Money, expenses: {} as Money, cashPaid: {} as Money, result: {} as Money, billedResult: {} as Money, expensesUnpaid: {} as Money };
    for (const s of series) {
      for (const [c, v] of Object.entries(s.billed)) add(totals.billed, c, v);
      for (const [c, v] of Object.entries(s.moneyIn)) add(totals.moneyIn, c, v);
      for (const [c, v] of Object.entries(s.expenses)) add(totals.expenses, c, v);
      for (const [c, v] of Object.entries(s.cashPaid)) add(totals.cashPaid, c, v);
    }
    for (const r of accrued) if (Number(r.unpaid) > 0) add(totals.expensesUnpaid, r.currency, r.unpaid);
    totals.result = minus(totals.moneyIn, totals.expenses);
    totals.billedResult = minus(totals.billed, totals.expenses);

    const byCategory = new Map<string, { category: string; amounts: Money }>();
    const bySource = new Map<string, { source: string; amounts: Money }>();
    const byDepartment = new Map<string, { department: string; expenses: Money; income: Money; billed: Money }>();
    const dept = (d: string) => {
      if (!byDepartment.has(d)) byDepartment.set(d, { department: d, expenses: {}, income: {}, billed: {} });
      return byDepartment.get(d)!;
    };
    for (const r of accrued) {
      if (!byCategory.has(r.category)) byCategory.set(r.category, { category: r.category, amounts: {} });
      add(byCategory.get(r.category)!.amounts, r.currency, r.amount);
      if (!bySource.has(r.source)) bySource.set(r.source, { source: r.source, amounts: {} });
      add(bySource.get(r.source)!.amounts, r.currency, r.amount);
      add(dept(r.department).expenses, r.currency, r.amount);
    }
    for (const r of collected) add(dept(r.department ?? 'UNASSIGNED').income, r.currency, r.amount);

    const receivables = {
      outstanding: {} as Money,
      overdue: {} as Money,
      unpaid: {} as Money,
      partiallyPaid: {} as Money,
      bills: 0,
      unpaidBills: 0,
      partiallyPaidBills: 0,
      overdueBills: 0,
      byDepartment: [] as Array<{ department: string; outstanding: Money; overdue: Money }>,
    };
    for (const r of outstanding) {
      add(receivables.outstanding, r.currency, r.outstanding);
      add(receivables.overdue, r.currency, r.overdue);
      add(receivables.unpaid, r.currency, r.unpaid);
      add(receivables.partiallyPaid, r.currency, r.partial);
      receivables.bills += Number(r.n);
      receivables.unpaidBills += Number(r.n_unpaid);
      receivables.partiallyPaidBills += Number(r.n_partial);
      receivables.overdueBills += Number(r.n_overdue);
      const key = r.department ?? 'UNASSIGNED';
      let row = receivables.byDepartment.find((x) => x.department === key);
      if (!row) receivables.byDepartment.push((row = { department: key, outstanding: {}, overdue: {} }));
      add(row.outstanding, r.currency, r.outstanding);
      add(row.overdue, r.currency, r.overdue);
    }

    // Salary expense is net pay, so advance recoveries are shown beside it to give the full salary cost.
    const peopleCost = { salaries: {} as Money, tutors: {} as Money, advanceRecovered: {} as Money, salaryCostBeforeRecovery: {} as Money };
    for (const s of series) {
      for (const [c, v] of Object.entries(s.salaries)) add(peopleCost.salaries, c, v);
      for (const [c, v] of Object.entries(s.tutors)) add(peopleCost.tutors, c, v);
    }
    for (const r of recovered) add(peopleCost.advanceRecovered, r.currency, r.amount);
    for (const c of new Set([...Object.keys(peopleCost.salaries), ...Object.keys(peopleCost.advanceRecovered)])) {
      peopleCost.salaryCostBeforeRecovery[c] = new Prisma.Decimal(peopleCost.salaries[c] ?? 0).add(peopleCost.advanceRecovered[c] ?? 0).toFixed(2);
    }

    // Refunds are also expenses (category Refunds), so Result already takes them off. These figures show them on their own.
    const refunds = { waiting: {} as Money, waitingCount: 0, approved: {} as Money, approvedCount: 0, rejectedCount: 0, paidOut: {} as Money, netMoneyIn: {} as Money };
    for (const r of refundRows) {
      if (r.status === 'REQUESTED') {
        add(refunds.waiting, r.currency, r.amount);
        refunds.waitingCount += Number(r.n);
      } else if (r.status === 'APPROVED') {
        add(refunds.approved, r.currency, r.amount);
        refunds.approvedCount += Number(r.n);
      } else if (r.status === 'REJECTED') {
        refunds.rejectedCount += Number(r.n);
      }
    }
    for (const r of refundPaid) add(refunds.paidOut, r.currency, r.amount);
    refunds.netMoneyIn = minus(totals.moneyIn, refunds.approved);

    const pending = { collections: {} as Money, collectionCount: 0, expenses: {} as Money, expenseCount: 0 };
    for (const r of pendingCollections) {
      add(pending.collections, r.currency, r.amount);
      pending.collectionCount += Number(r.n);
    }
    for (const r of pendingExpenses) {
      add(pending.expenses, r.currency, r.amount);
      pending.expenseCount += Number(r.n);
    }

    const adjustments = {
      reversals: [] as Array<{ source: string; moneyIn: Money; moneyOut: Money; count: number }>,
      reversalCount: 0,
      adjustmentsIn: {} as Money,
      adjustmentsOut: {} as Money,
      adjustmentCount: 0,
    };
    for (const r of corrections) {
      if (r.kind === 'REVERSAL') {
        let row = adjustments.reversals.find((x) => x.source === r.source);
        if (!row) adjustments.reversals.push((row = { source: r.source, moneyIn: {}, moneyOut: {}, count: 0 }));
        add(r.direction === 'MONEY_IN' ? row.moneyIn : row.moneyOut, r.currency, r.amount);
        row.count += Number(r.n);
        adjustments.reversalCount += Number(r.n);
      } else {
        add(r.direction === 'MONEY_IN' ? adjustments.adjustmentsIn : adjustments.adjustmentsOut, r.currency, r.amount);
        adjustments.adjustmentCount += Number(r.n);
      }
    }
    adjustments.reversals.sort((a, b) => a.source.localeCompare(b.source));

    const accountRows = positions.filter(
      (a) => (!acct || a.id === acct) && (!cur || a.currency === cur) && (a.status === 'ACTIVE' || Number(a.balance) !== 0),
    );

    const consolidated = q.reportingCurrency
      ? await this.consolidate(q.reportingCurrency, to, { billed: totals.billed, moneyIn: totals.moneyIn, expenses: totals.expenses, cashPaid: totals.cashPaid })
      : null;

    return {
      range: { from, to },
      department: dep,
      months: series,
      totals,
      pending,
      expenseByCategory: [...byCategory.values()].sort((a, b) => a.category.localeCompare(b.category)),
      expenseBySource: [...bySource.values()].sort((a, b) => a.source.localeCompare(b.source)),
      departments: [...byDepartment.values()].sort((a, b) => a.department.localeCompare(b.department)),
      receivables,
      peopleCost,
      refunds,
      adjustments,
      cash: { ...cash, accounts: accountRows },
      borrowing: dep ? null : await this.borrowingSection(fromDay, toDay, acct, cur),
      exchange: dep ? null : await this.exchangeSection(fromDay, toDay, acct, cur),
      consolidated,
    };
  }

  /**
   * Realised exchange gains and losses on completed cross-currency transfers, in the currency received,
   * against the recorded rate for the transfer day. Not income or expense (client document Module 9);
   * bank fees are separate expenses. Transfers made with no rate on file are counted as unmeasured.
   */
  private async exchangeSection(fromDay: string, toDay: string, acct: string | null, cur: string | null) {
    const rows = await this.prisma.$queryRaw<Array<{ currency: Currency; gain: Prisma.Decimal | null; loss: Prisma.Decimal | null; measured: bigint; unmeasured: bigint }>>`
      SELECT d.currency,
             SUM(CASE WHEN t.exchange_difference > 0 THEN t.exchange_difference ELSE 0 END) AS gain,
             SUM(CASE WHEN t.exchange_difference < 0 THEN -t.exchange_difference ELSE 0 END) AS loss,
             COUNT(t.exchange_difference) AS measured,
             COUNT(*) - COUNT(t.exchange_difference) AS unmeasured
      FROM fund_transfers t
      JOIN finance_accounts s ON s.id = t.source_account_id
      JOIN finance_accounts d ON d.id = t.destination_account_id
      WHERE t.status = 'COMPLETED' AND s.currency <> d.currency
        AND t.transfer_date BETWEEN ${fromDay}::date AND ${toDay}::date
        AND (${acct}::text IS NULL OR t.source_account_id::text = ${acct} OR t.destination_account_id::text = ${acct})
        AND (${cur}::text IS NULL OR d.currency::text = ${cur})
      GROUP BY d.currency`;
    const result = { gain: none(), loss: none(), net: none(), measured: 0, unmeasured: 0 };
    for (const r of rows) {
      const gain = r.gain ?? new Prisma.Decimal(0);
      const loss = r.loss ?? new Prisma.Decimal(0);
      add(result.gain, r.currency, gain);
      add(result.loss, r.currency, loss);
      add(result.net, r.currency, gain.sub(loss));
      result.measured += Number(r.measured);
      result.unmeasured += Number(r.unmeasured);
    }
    return result;
  }

  /**
   * Money borrowed and lent. Kept apart from income, expenses and the result on purpose: borrowing is a debt, not income,
   * and repaying it is not an expense. Movements count when posted (reversed ones are left out); "now owed" is the
   * position at the end of the period. Opening balances moved no money, so an account filter leaves them out of the movements.
   */
  private async borrowingSection(fromDay: string, toDay: string, acct: string | null, cur: string | null) {
    const [moves, positions] = await Promise.all([
      this.prisma.$queryRaw<Array<{ direction: string; kind: string; opening: boolean; currency: Currency; amount: Prisma.Decimal; n: bigint }>>`
        SELECT b.direction::text AS direction, m.kind::text AS kind, (m.account_id IS NULL) AS opening, b.currency, SUM(m.amount) AS amount, COUNT(*) AS n
        FROM borrowing_movements m JOIN borrowings b ON b.id = m.borrowing_id
        WHERE m.status = 'POSTED' AND m.movement_date BETWEEN ${fromDay}::date AND ${toDay}::date
          AND (${acct}::text IS NULL OR m.account_id::text = ${acct})
          AND (${cur}::text IS NULL OR b.currency::text = ${cur})
        GROUP BY 1, 2, 3, 4`,
      this.prisma.$queryRaw<Array<{ direction: string; currency: Currency; owed: Prisma.Decimal; n: bigint }>>`
        SELECT direction, currency, SUM(owed) AS owed, COUNT(*) AS n FROM (
          SELECT b.direction::text AS direction, b.currency,
                 SUM(CASE WHEN m.kind = 'START' THEN m.amount ELSE -m.amount END) AS owed
          FROM borrowing_movements m JOIN borrowings b ON b.id = m.borrowing_id
          WHERE m.status = 'POSTED' AND m.movement_date <= ${toDay}::date
            AND (${cur}::text IS NULL OR b.currency::text = ${cur})
          GROUP BY b.id, 1, 2
        ) per WHERE owed > 0 GROUP BY 1, 2`,
    ]);
    const side = () => ({ received: none(), paidOut: none(), openingBalances: none(), repaid: none(), owedNow: none(), openCount: 0 });
    const result = { borrowed: side(), lent: side() };
    for (const r of moves) {
      const s = r.direction === 'BORROWED' ? result.borrowed : result.lent;
      if (r.kind === 'START') {
        // Borrowed money comes in; lent money goes out. Opening balances moved nothing.
        add(r.opening ? s.openingBalances : r.direction === 'BORROWED' ? s.received : s.paidOut, r.currency, r.amount);
      } else {
        add(s.repaid, r.currency, r.amount);
      }
    }
    for (const r of positions) {
      const s = r.direction === 'BORROWED' ? result.borrowed : result.lent;
      add(s.owedNow, r.currency, r.owed);
      s.openCount += Number(r.n);
    }
    return result;
  }

  /**
   * Finance Home. Period figures (revenue, collections, expenses, results, cash flow) follow the
   * filters; position figures (receivables, obligations, cash, pending work) are as of now.
   * Revenue is the value of bills issued in the period, whether paid or not.
   */
  async dashboard(q: ReportQueryDto) {
    const dep = q.department ?? null;

    const [overview, openExpenses, counts, account, cashNow] = await Promise.all([
      this.overview(q),
      this.prisma.expense.findMany({
        where: { cancelledAt: null, verification: { in: ['PENDING_VERIFICATION', 'VERIFIED'] }, ...(dep ? { department: dep as never } : {}) },
        select: { amount: true, amountPaid: true, currency: true, category: true, verification: true, approvedBy: true },
      }),
      this.prisma.$queryRaw<Array<Record<string, bigint>>>`
        SELECT
          (SELECT COUNT(*) FROM payment_submissions WHERE verification = 'PENDING_VERIFICATION') AS payments,
          (SELECT COUNT(*) FROM tutor_payment_statements WHERE status = 'PENDING_REVIEW') AS tutors,
          (SELECT COUNT(*) FROM payroll_runs WHERE status = 'PENDING_REVIEW') AS payroll,
          (SELECT COUNT(*) FROM collection_refunds WHERE status = 'REQUESTED') AS refunds,
          (SELECT COUNT(*) FROM bank_statements WHERE status IN ('IN_PROGRESS', 'PENDING_REVIEW')) AS reconciliations,
          (SELECT COUNT(*) FROM fund_transfers WHERE status = 'PENDING_CONFIRMATION') AS transfers,
          (SELECT COUNT(*) FROM invoices WHERE status IN ('ISSUED', 'PARTIALLY_PAID') AND total > amount_paid AND due_date < CURRENT_DATE) AS overdue`,
      q.accountId ? this.accounts.get(q.accountId) : Promise.resolve(null),
      // Position cards are as of now, whatever period is chosen.
      this.accounts.summary({}),
    ]);

    const months = overview.months.map((m) => {
      const netCash: Money = minus(m.moneyIn, m.cashPaid);
      return { month: m.month, moneyIn: m.moneyIn, expenses: m.expenses, cashPaid: m.cashPaid, revenue: m.billed, netCash };
    });
    const revenue = overview.totals.billed;
    const operatingResult = overview.totals.billedResult;

    // Approved but unpaid: verified, past any approval, money still to go out. Tutor payments, payroll
    // and refunds all arrive here as expenses, so their category says where they came from.
    const obligations = { total: {} as Money, payroll: {} as Money, tutors: {} as Money, refunds: {} as Money, expenses: {} as Money, count: 0 };
    let expensesToVerify = 0;
    let expensesToApprove = 0;
    let expensesToPay = 0;
    for (const e of openExpenses) {
      if (e.verification === 'PENDING_VERIFICATION') {
        expensesToVerify++;
        continue;
      }
      if (needsApproval(e)) {
        expensesToApprove++;
        continue;
      }
      const left = e.amount.sub(e.amountPaid);
      if (left.lte(0)) continue;
      expensesToPay++;
      obligations.count++;
      add(obligations.total, e.currency, left);
      const bucket = e.category === 'SALARIES' ? obligations.payroll : e.category === 'TUTOR_PAYMENTS' ? obligations.tutors : e.category === 'REFUNDS' ? obligations.refunds : obligations.expenses;
      add(bucket, e.currency, left);
    }

    const c = counts[0] ?? {};
    const n = (k: string) => Number(c[k] ?? 0);
    const pending = {
      payments: n('payments'),
      expensesToVerify,
      expensesToApprove,
      expensesToPay,
      tutors: n('tutors'),
      payroll: n('payroll'),
      refunds: n('refunds'),
      reconciliations: n('reconciliations'),
      transfers: n('transfers'),
      overdueBills: n('overdue'),
      total: 0,
    };
    pending.total = Object.entries(pending).reduce((sum, [k, v]) => (k === 'total' ? sum : sum + v), 0);

    const cash = account
      ? { asOf: new Date(), totals: [{ currency: account.currency, total: account.balance }], consolidated: null }
      : cashNow;

    const { moneyIn, expenses, cashPaid, result } = overview.totals;
    return {
      range: overview.range,
      department: overview.department,
      account: account ? { id: account.id, name: account.name, currency: account.currency } : null,
      months,
      totals: { moneyIn, expenses, cashPaid, result, revenue, operatingResult },
      receivables: overview.receivables,
      refunds: overview.refunds,
      obligations,
      pending,
      cash,
    };
  }

  /** Converts each measure into one currency, saying which rate (and from which day) was used. */
  private async consolidate(target: Currency, asOf: Date, measures: { billed: Money; moneyIn: Money; expenses: Money; cashPaid: Money }) {
    const currencies = new Set(Object.values(measures).flatMap((m) => Object.keys(m)));
    const conversions: Array<{ currency: string; rate: string; rateDate: Date }> = [];
    const missingRates: string[] = [];
    const sums = { billed: new Prisma.Decimal(0), moneyIn: new Prisma.Decimal(0), expenses: new Prisma.Decimal(0), cashPaid: new Prisma.Decimal(0) };
    for (const c of currencies) {
      const resolved = await this.rates.resolve(c as Currency, target, asOf);
      if (!resolved) {
        missingRates.push(c);
        continue;
      }
      for (const k of Object.keys(sums) as Array<keyof typeof sums>) sums[k] = sums[k].add(new Prisma.Decimal(measures[k][c] ?? 0).mul(resolved.rate));
      if (c !== target) conversions.push({ currency: c, rate: resolved.rate.toString(), rateDate: resolved.rateDate });
    }
    return {
      reportingCurrency: target,
      billed: sums.billed.toFixed(2),
      moneyIn: sums.moneyIn.toFixed(2),
      expenses: sums.expenses.toFixed(2),
      cashPaid: sums.cashPaid.toFixed(2),
      result: sums.moneyIn.sub(sums.expenses).toFixed(2),
      billedResult: sums.billed.sub(sums.expenses).toFixed(2),
      conversions,
      missingRates,
    };
  }

  // ── Records behind a figure ───────────────────────────────────────────────

  /** The records behind a figure, for the same filters. */
  async drilldown(q: DrilldownQueryDto, exportLimit?: number): Promise<{ kind: string; rows: ReportRow[] }> {
    const { from, to } = this.range(q);
    const take = exportLimit ?? q.limit ?? 100;
    const kind = q.kind ?? 'income';
    const billDep = this.billDepartment(q.department);
    const noIncome = !!q.department && !billDep;
    const dayAfter = new Date(to.getTime() + DAY_MS);
    const cur = q.currency ? { currency: q.currency } : {};
    const expenseFilter = {
      ...(q.department ? { department: q.department as never } : {}),
      ...(q.category ? { category: q.category } : {}),
      ...(q.source ? { sourceModule: q.source } : {}),
    };
    const student = (s?: { firstName: string; lastName: string | null } | null) => [s?.firstName, s?.lastName].filter(Boolean).join(' ') || 'Student';

    switch (kind) {
      case 'income': {
        if (noIncome) return { kind, rows: [] };
        const rows = await this.prisma.collection.findMany({
          where: {
            status: 'POSTED',
            collectedAt: { gte: from, lte: to },
            ...cur,
            ...(q.accountId ? { accountId: q.accountId } : {}),
            ...(billDep ? { invoice: { sourceDepartment: billDep } } : {}),
          },
          orderBy: { collectedAt: 'desc' },
          take,
          include: { invoice: { select: { id: true, businessId: true, sourceDepartment: true } }, student: { select: { firstName: true, lastName: true } }, account: { select: { name: true } } },
        });
        return {
          kind,
          rows: rows.map((c) => ({
            id: c.id,
            reference: c.businessId,
            date: c.collectedAt,
            title: student(c.student),
            detail: `${c.invoice.businessId} · ${c.account.name}`,
            department: c.invoice.sourceDepartment,
            amount: c.amount.toFixed(2),
            currency: c.currency,
            href: `/finance/money-in/bills/${c.invoice.id}`,
          })),
        };
      }

      case 'billed': {
        if (noIncome) return { kind, rows: [] };
        const rows = await this.prisma.invoice.findMany({
          where: { status: { notIn: ['DRAFT', 'VOIDED'] }, issuedAt: { gte: from, lt: dayAfter }, ...cur, ...(billDep ? { sourceDepartment: billDep } : {}) },
          orderBy: { issuedAt: 'desc' },
          take,
          include: { student: { select: { firstName: true, lastName: true } } },
        });
        return {
          kind,
          rows: rows.map((i) => ({
            id: i.id,
            reference: i.businessId,
            date: i.issuedAt ?? i.createdAt,
            title: student(i.student),
            detail: [i.productName, i.dueDate ? `due ${i.dueDate.toISOString().slice(0, 10)}` : null].filter(Boolean).join(' · ') || 'Bill',
            department: i.sourceDepartment,
            amount: i.total.toFixed(2),
            currency: i.currency,
            status: i.status,
            href: `/finance/money-in/bills/${i.id}`,
          })),
        };
      }

      case 'receivables': {
        if (noIncome) return { kind, rows: [] };
        const status = q.status ?? null;
        const curCode = q.currency ?? null;
        const dep = billDep ?? null;
        const rows = await this.prisma.$queryRaw<
          Array<{ id: string; business_id: string; issued_at: Date | null; due_date: Date | null; currency: Currency; total: Prisma.Decimal; amount_paid: Prisma.Decimal; department: string | null; first_name: string | null; last_name: string | null; product_name: string | null }>
        >`
          SELECT i.id, i.business_id, i.issued_at, i.due_date, i.currency, i.total, i.amount_paid, i.source_department::text AS department,
                 s.first_name, s.last_name, i.product_name
          FROM invoices i LEFT JOIN students s ON s.id = i.student_id
          WHERE i.status IN ('ISSUED', 'PARTIALLY_PAID') AND i.total > i.amount_paid
            AND (${curCode}::text IS NULL OR i.currency::text = ${curCode})
            AND (${dep}::text IS NULL OR i.source_department::text = ${dep})
            AND (${status}::text IS NULL
                 OR (${status} = 'UNPAID' AND i.amount_paid = 0)
                 OR (${status} = 'PARTIALLY_PAID' AND i.amount_paid > 0)
                 OR (${status} = 'OVERDUE' AND i.due_date < CURRENT_DATE))
          ORDER BY i.due_date ASC NULLS LAST, i.business_id
          LIMIT ${take}`;
        const now = today();
        return {
          kind,
          rows: rows.map((r) => {
            const overdue = !!r.due_date && r.due_date < now;
            return {
              id: r.id,
              reference: r.business_id,
              date: r.due_date ?? r.issued_at ?? now,
              title: [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Student',
              detail: `${r.due_date ? `Due ${r.due_date.toISOString().slice(0, 10)}` : 'No due date'} · billed ${r.total.toFixed(2)}${r.product_name ? ` · ${r.product_name}` : ''}`,
              department: r.department,
              amount: r.total.sub(r.amount_paid).toFixed(2),
              currency: r.currency,
              status: overdue ? 'OVERDUE' : Number(r.amount_paid) > 0 ? 'PARTIALLY_PAID' : 'UNPAID',
              href: `/finance/money-in/bills/${r.id}`,
            };
          }),
        };
      }

      case 'refunds': {
        if (noIncome) return { kind, rows: [] };
        const rows = await this.prisma.collectionRefund.findMany({
          where: {
            OR: [{ status: 'REQUESTED' }, { decidedAt: { gte: from, lt: dayAfter } }],
            ...cur,
            ...(billDep ? { collection: { invoice: { sourceDepartment: billDep } } } : {}),
          },
          orderBy: { requestedAt: 'desc' },
          take,
          include: { collection: { select: { businessId: true, student: { select: { firstName: true, lastName: true } }, invoice: { select: { businessId: true, sourceDepartment: true } } } } },
        });
        return {
          kind,
          rows: rows.map((r) => ({
            id: r.id,
            reference: r.businessId,
            date: r.decidedAt ?? r.requestedAt,
            title: student(r.collection.student),
            detail: `${r.collection.invoice.businessId} · ${r.reason}`,
            department: r.collection.invoice.sourceDepartment,
            amount: r.amount.toFixed(2),
            currency: r.currency,
            status: r.status,
            href: '/finance/money-out/refunds',
          })),
        };
      }

      case 'adjustments': {
        const rows = await this.prisma.ledgerEntry.findMany({
          where: {
            OR: [{ reversesEntryId: { not: null } }, { sourceModule: 'ADJUSTMENT' }],
            entryDate: { gte: from, lte: to },
            ...cur,
            ...(q.accountId ? { accountId: q.accountId } : {}),
          },
          orderBy: { entryDate: 'desc' },
          take,
          include: { account: { select: { name: true } }, reverses: { select: { businessId: true, sourceModule: true, reversalReason: true } } },
        });
        return {
          kind,
          rows: rows.map((l) => ({
            id: l.id,
            reference: l.businessId,
            date: l.entryDate,
            title: l.description,
            detail: `${l.account.name}${l.reverses ? ` · reverses ${l.reverses.businessId}` : ''}${l.reversalReason ? ` · ${l.reversalReason}` : ''}`,
            department: null,
            amount: (l.direction === 'MONEY_OUT' ? l.amount.neg() : l.amount).toFixed(2),
            currency: l.currency,
            status: l.reversesEntryId ? 'REVERSAL' : 'ADJUSTMENT',
            href: `/finance/accounts/${l.accountId}`,
          })),
        };
      }

      case 'pending-collections': {
        if (noIncome) return { kind, rows: [] };
        const rows = await this.prisma.paymentSubmission.findMany({
          where: {
            verification: 'PENDING_VERIFICATION',
            paymentDate: { gte: from, lte: to },
            ...cur,
            ...(billDep ? { invoice: { sourceDepartment: billDep } } : {}),
          },
          orderBy: { paymentDate: 'desc' },
          take,
          include: { invoice: { select: { businessId: true, sourceDepartment: true, student: { select: { firstName: true, lastName: true } } } } },
        });
        return {
          kind,
          rows: rows.map((s) => ({
            id: s.id,
            reference: s.businessId,
            date: s.paymentDate,
            title: student(s.invoice.student),
            detail: `${s.invoice.businessId} · ${s.paymentMethod}`,
            department: s.invoice.sourceDepartment,
            amount: s.amountReceived.toFixed(2),
            currency: s.currency,
            status: 'PENDING_VERIFICATION',
            href: '/finance/money-in/verify',
          })),
        };
      }

      case 'cash-out': {
        const rows = await this.prisma.expensePayment.findMany({
          where: {
            status: 'POSTED',
            paidAt: { gte: from, lte: to },
            ...cur,
            ...(q.accountId ? { accountId: q.accountId } : {}),
            ...(Object.keys(expenseFilter).length ? { expense: expenseFilter } : {}),
          },
          orderBy: { paidAt: 'desc' },
          take,
          include: { expense: { select: { id: true, businessId: true, description: true, department: true } } },
        });
        return {
          kind,
          rows: rows.map((p) => ({
            id: p.id,
            reference: p.businessId,
            date: p.paidAt,
            title: p.expense.description,
            detail: `${p.expense.businessId} · ${p.method}`,
            department: p.expense.department,
            amount: p.amount.toFixed(2),
            currency: p.currency,
            href: `/finance/money-out/${p.expense.id}`,
          })),
        };
      }

      case 'exception':
        return { kind, rows: q.check ? await this.exceptionRows(q.check, q, take) : [] };

      default: {
        // expenses and pending-expenses
        const pendingOnly = kind === 'pending-expenses';
        const rows = await this.prisma.expense.findMany({
          where: {
            verification: pendingOnly ? 'PENDING_VERIFICATION' : 'VERIFIED',
            cancelledAt: null,
            expenseDate: { gte: from, lte: to },
            ...cur,
            ...expenseFilter,
          },
          orderBy: { expenseDate: 'desc' },
          take,
        });
        return {
          kind,
          rows: rows.map((e) => ({
            id: e.id,
            reference: e.businessId,
            date: e.expenseDate,
            title: e.description,
            detail: `${e.category.replace(/_/g, ' ').toLowerCase()}${e.payeeName ? ` · ${e.payeeName}` : ''}`,
            department: e.department,
            amount: e.amount.toFixed(2),
            currency: e.currency,
            status: pendingOnly ? 'PENDING_VERIFICATION' : e.amountPaid.gte(e.amount) ? 'PAID' : e.amountPaid.gt(0) ? 'PARTIALLY_PAID' : 'UNPAID',
            href: `/finance/money-out/${e.id}`,
          })),
        };
      }
    }
  }

  // ── Exceptions ────────────────────────────────────────────────────────────

  /** Every data check with how many records it found (capped at 200), for the Exceptions report. */
  async exceptions(q: ReportQueryDto) {
    const results = await Promise.all(
      EXCEPTION_CHECKS.map(async (check) => {
        const rows = await this.exceptionRows(check, q, 201);
        return { check, label: CHECKS[check].label, help: CHECKS[check].help, count: Math.min(rows.length, 200), more: rows.length > 200 };
      }),
    );
    return { range: this.range(q), checks: results };
  }

  private async exceptionRows(check: ExceptionCheck, q: ReportQueryDto, take: number): Promise<ReportRow[]> {
    const { from, to } = this.range(q);
    const dayAfter = new Date(to.getTime() + DAY_MS);
    const now = today();
    const cur = q.currency ?? null;
    const dep = q.department ?? null;
    const billDep = this.billDepartment(q.department) ?? null;
    const incomeAllowed = !dep || !!billDep;

    switch (check) {
      case 'missing-rate': {
        const used = await this.prisma.financeAccount.findMany({ where: { status: 'ACTIVE' }, select: { currency: true }, distinct: ['currency'] });
        const codes = used.map((u) => u.currency).sort();
        if (codes.length < 2) return [];
        const rows: ReportRow[] = [];
        for (let i = 0; i < codes.length; i++) {
          for (let j = i + 1; j < codes.length; j++) {
            const resolved = await this.rates.resolve(codes[i], codes[j], to);
            const pair = `${codes[i]}/${codes[j]}`;
            if (!resolved) {
              rows.push({ id: pair, reference: pair, date: to, title: `No ${codes[i]} to ${codes[j]} exchange rate`, detail: 'Enter a rate on the Cash & bank report', department: null, amount: null, currency: null, href: '/finance/reports?tab=cash' });
            } else if (to.getTime() - resolved.rateDate.getTime() > 31 * DAY_MS) {
              rows.push({ id: pair, reference: pair, date: resolved.rateDate, title: `${pair} rate is more than a month old`, detail: `Latest rate ${resolved.rate.toString()}`, department: null, amount: null, currency: null, href: '/finance/reports?tab=cash' });
            }
          }
        }
        return rows;
      }

      case 'stale-submissions': {
        if (!incomeAllowed) return [];
        const rows = await this.prisma.paymentSubmission.findMany({
          where: {
            verification: 'PENDING_VERIFICATION',
            submittedAt: { lt: new Date(Date.now() - 3 * DAY_MS) },
            ...(cur ? { currency: cur } : {}),
            ...(billDep ? { invoice: { sourceDepartment: billDep as never } } : {}),
          },
          orderBy: { submittedAt: 'asc' },
          take,
          include: { invoice: { select: { businessId: true, sourceDepartment: true } } },
        });
        return rows.map((s) => ({
          id: s.id,
          reference: s.businessId,
          date: s.submittedAt,
          title: `Payment for ${s.invoice.businessId}`,
          detail: `Submitted ${s.submittedAt.toISOString().slice(0, 10)} · ${s.paymentMethod}`,
          department: s.invoice.sourceDepartment,
          amount: s.amountReceived.toFixed(2),
          currency: s.currency,
          href: '/finance/money-in/verify',
        }));
      }

      case 'unreconciled-accounts': {
        const lastMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
        const lastEnd = lastMonthEnd.toISOString().slice(0, 10);
        const rows = await this.prisma.$queryRaw<Array<{ id: string; business_id: string; name: string; currency: Currency; last_end: Date | null }>>`
          SELECT a.id, a.business_id, a.name, a.currency,
                 (SELECT MAX(s.period_end) FROM bank_statements s WHERE s.account_id = a.id AND s.status = 'CLOSED') AS last_end
          FROM finance_accounts a
          WHERE a.type = 'BANK' AND a.status = 'ACTIVE' AND a.opening_balance_date <= ${lastEnd}::date
            AND (${cur}::text IS NULL OR a.currency::text = ${cur})
          ORDER BY a.name`;
        return rows
          .filter((a) => !a.last_end || a.last_end < lastMonthEnd)
          .slice(0, take)
          .map((a) => ({
            id: a.id,
            reference: a.business_id,
            date: a.last_end ?? lastMonthEnd,
            title: a.name,
            detail: a.last_end ? `Reconciled up to ${a.last_end.toISOString().slice(0, 10)}` : 'Never reconciled',
            department: null,
            amount: null,
            currency: a.currency,
            href: `/finance/accounts/${a.id}`,
          }));
      }

      case 'reconciliation-differences': {
        const rows = await this.prisma.ledgerEntry.findMany({
          where: { reconciliation: 'DIFFERENCE', status: 'POSTED', ...(cur ? { currency: cur } : {}), ...(q.accountId ? { accountId: q.accountId } : {}) },
          orderBy: { entryDate: 'desc' },
          take,
          include: { account: { select: { name: true } } },
        });
        return rows.map((l) => ({
          id: l.id,
          reference: l.businessId,
          date: l.entryDate,
          title: l.description,
          detail: l.account.name,
          department: null,
          amount: (l.direction === 'MONEY_OUT' ? l.amount.neg() : l.amount).toFixed(2),
          currency: l.currency,
          href: `/finance/accounts/${l.accountId}?reconciliation=DIFFERENCE`,
        }));
      }

      case 'bills-without-department':
      case 'overpaid-bills': {
        if (dep) return [];
        const rows = await this.prisma.invoice.findMany({
          where:
            check === 'overpaid-bills'
              ? { status: 'OVERPAID', ...(cur ? { currency: cur } : {}) }
              : { status: { notIn: ['DRAFT', 'VOIDED'] }, sourceDepartment: null, issuedAt: { gte: from, lt: dayAfter }, ...(cur ? { currency: cur } : {}) },
          orderBy: { issuedAt: 'desc' },
          take,
          include: { student: { select: { firstName: true, lastName: true } } },
        });
        return rows.map((i) => ({
          id: i.id,
          reference: i.businessId,
          date: i.issuedAt ?? i.createdAt,
          title: [i.student.firstName, i.student.lastName].filter(Boolean).join(' ') || 'Student',
          detail: check === 'overpaid-bills' ? `Billed ${i.total.toFixed(2)} · collected ${i.amountPaid.toFixed(2)}` : 'No department on the bill',
          department: null,
          amount: (check === 'overpaid-bills' ? i.amountPaid.sub(i.total) : i.total).toFixed(2),
          currency: i.currency,
          href: `/finance/money-in/bills/${i.id}`,
        }));
      }

      case 'expenses-without-evidence': {
        const rows = await this.prisma.expense.findMany({
          where: {
            verification: 'VERIFIED',
            cancelledAt: null,
            evidenceUrl: null,
            // Salaries, tutor payments and refunds come from their own module records, not a receipt.
            category: { notIn: ['SALARIES', 'TUTOR_PAYMENTS', 'REFUNDS'] },
            expenseDate: { gte: from, lte: to },
            ...(cur ? { currency: cur } : {}),
            ...(dep ? { department: dep as never } : {}),
          },
          orderBy: { expenseDate: 'desc' },
          take,
        });
        return rows.map((e) => ({
          id: e.id,
          reference: e.businessId,
          date: e.expenseDate,
          title: e.description,
          detail: e.category.replace(/_/g, ' ').toLowerCase(),
          department: e.department,
          amount: e.amount.toFixed(2),
          currency: e.currency,
          href: `/finance/money-out/${e.id}`,
        }));
      }

      case 'payments-without-reference': {
        const rows = await this.prisma.expensePayment.findMany({
          where: {
            status: 'POSTED',
            paidAt: { gte: from, lte: to },
            OR: [{ reference: null }, { reference: '' }],
            NOT: { method: { contains: 'cash', mode: 'insensitive' } },
            ...(cur ? { currency: cur } : {}),
            ...(q.accountId ? { accountId: q.accountId } : {}),
            ...(dep ? { expense: { department: dep as never } } : {}),
          },
          orderBy: { paidAt: 'desc' },
          take,
          include: { expense: { select: { id: true, businessId: true, description: true, department: true } } },
        });
        return rows.map((p) => ({
          id: p.id,
          reference: p.businessId,
          date: p.paidAt,
          title: p.expense.description,
          detail: `${p.expense.businessId} · ${p.method}`,
          department: p.expense.department,
          amount: p.amount.toFixed(2),
          currency: p.currency,
          href: `/finance/money-out/${p.expense.id}`,
        }));
      }

      case 'old-unpaid-expenses': {
        const cutoff = new Date(now.getTime() - 30 * DAY_MS).toISOString().slice(0, 10);
        const rows = await this.prisma.$queryRaw<Array<{ id: string; business_id: string; expense_date: Date; description: string; department: string; currency: Currency; left: Prisma.Decimal; category: string }>>`
          SELECT e.id, e.business_id, e.expense_date, e.description, e.department::text AS department, e.currency, e.amount - e.amount_paid AS left, e.category::text AS category
          FROM expenses e
          WHERE e.verification = 'VERIFIED' AND e.cancelled_at IS NULL AND e.amount > e.amount_paid AND e.expense_date < ${cutoff}::date
            AND (${cur}::text IS NULL OR e.currency::text = ${cur})
            AND (${dep}::text IS NULL OR e.department::text = ${dep})
          ORDER BY e.expense_date
          LIMIT ${take}`;
        return rows.map((e) => ({
          id: e.id,
          reference: e.business_id,
          date: e.expense_date,
          title: e.description,
          detail: `${e.category.replace(/_/g, ' ').toLowerCase()} · still to pay`,
          department: e.department,
          amount: e.left.toFixed(2),
          currency: e.currency,
          href: `/finance/money-out/${e.id}`,
        }));
      }
    }
  }

  // ── CSV exports ───────────────────────────────────────────────────────────

  /** Month-by-month figures, one row per month and currency. */
  async monthsCsv(q: ReportQueryDto) {
    const report = await this.overview(q);
    const currencies = new Set<string>();
    for (const m of report.months) for (const k of [...Object.keys(m.billed), ...Object.keys(m.moneyIn), ...Object.keys(m.expenses), ...Object.keys(m.cashPaid)]) currencies.add(k);
    const rows: string[][] = [['Month', 'Currency', 'Billed', 'Collected', 'Expenses incurred', 'Result (collected less expenses)', 'Paid out', 'Salaries', 'Tutor payments']];
    for (const m of report.months) {
      for (const c of [...currencies].sort()) {
        const get = (x: Record<string, string>) => x[c] ?? '0.00';
        const moneyIn = get(m.moneyIn);
        const expenses = get(m.expenses);
        rows.push([m.month, c, get(m.billed), moneyIn, expenses, new Prisma.Decimal(moneyIn).sub(expenses).toFixed(2), get(m.cashPaid), get(m.salaries), get(m.tutors)]);
      }
    }
    return toCsv(rows);
  }

  /** Every record behind a figure (up to 5,000), for a spreadsheet. */
  async recordsCsv(q: DrilldownQueryDto) {
    const { rows } = await this.drilldown(q, 5000);
    const header = ['Reference', 'Date', 'Name or description', 'Detail', 'Department', 'Status', 'Currency', 'Amount'];
    return toCsv([
      header,
      ...rows.map((r) => [r.reference, new Date(r.date).toISOString().slice(0, 10), r.title, r.detail, r.department ?? '', r.status ?? '', r.currency ?? '', r.amount ?? '']),
    ]);
  }
}

/** RFC 4180 CSV. Cells that a spreadsheet would read as a formula are prefixed with an apostrophe. */
export function toCsv(rows: string[][]): string {
  const cell = (v: string) => {
    let text = v ?? '';
    if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
