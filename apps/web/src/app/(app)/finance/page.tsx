import * as React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, CheckCircle2, FilePlus2, GraduationCap, HandCoins, Receipt, Undo2, Users, Wallet } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { formatDate, formatMoney, formatPeriod, greeting } from '@/lib/finance/format';
import { financeApi } from '@/lib/finance/api';
import { chartStart, describeRange, resolvePeriod } from '@/lib/finance/period';
import { TRANSACTION_STATUS_FILTERS, TRANSACTION_TYPES, type FinanceDashboard, type MoneyByCurrency, type TransactionRow } from '@/lib/finance/reports';
import type { Currency, StatementSummaryRow, Transfer } from '@/lib/finance/types';

import { CashFlowChart, MonthBars } from './components/DashboardCharts';
import { DashboardFilters } from './components/DashboardFilters';
import { NewTransferButton } from './components/NewTransferButton';
import { TransactionsList } from './components/TransactionsList';
import { errorStatus } from '@/lib/errors/plain-error';

interface InboxItem {
  key: string;
  title: string;
  detail: string;
  amount?: string;
  href: string;
  action: string;
}

interface SearchParams {
  period?: string;
  from?: string;
  to?: string;
  department?: string;
  accountId?: string;
  currency?: string;
  type?: string;
  status?: string;
}

function transferItem(t: Transfer): InboxItem {
  const route = `${t.source?.name ?? 'Account'} to ${t.destination?.name ?? 'account'}`;
  const sourceCurrency = t.source?.currency ?? 'AED';
  return {
    key: `transfer-${t.id}`,
    title: t.approvedBy ? 'Confirm transfer' : 'Transfer waiting',
    detail: `${route} · ${formatDate(t.transferDate)}`,
    amount: formatMoney(t.amountSent, sourceCurrency),
    href: `/finance/accounts/${t.sourceAccountId}`,
    action: 'Open',
  };
}

function statementItem(s: StatementSummaryRow, canApprove: boolean): InboxItem {
  const pending = s.status === 'PENDING_REVIEW';
  return {
    key: `statement-${s.id}`,
    title: pending ? 'Review reconciliation' : 'Reconciliation in progress',
    detail: `${s.account.name} · ${formatDate(s.periodStart)} to ${formatDate(s.periodEnd)}`,
    href: `/finance/statements/${s.id}`,
    action: pending && canApprove ? 'Review' : 'Open',
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Money in each currency, one per line. Negative amounts are marked in words as well as colour. */
function Amounts({ money, currencies, size = 'lg' }: { money: MoneyByCurrency; currencies: Currency[]; size?: 'lg' | 'sm' }) {
  const shown = currencies.filter((c) => money[c] !== undefined && Number(money[c]) !== 0);
  if (shown.length === 0) return <p className={size === 'lg' ? 'text-2xl font-semibold text-slate-400' : 'text-sm text-slate-400'}>{formatMoney(0, currencies[0] ?? 'AED')}</p>;
  return (
    <div className="space-y-0.5">
      {shown.map((c) => {
        const v = Number(money[c]);
        return (
          <p key={c} className={`${size === 'lg' ? 'text-xl font-semibold sm:text-2xl' : 'text-sm font-medium'} tabular-nums ${v < 0 ? 'text-red-700' : 'text-slate-900'}`}>
            {formatMoney(v, c)}
            {v < 0 && <span className="sr-only"> (loss)</span>}
          </p>
        );
      })}
    </div>
  );
}

function SummaryCard({ label, basis, href, children, footer }: { label: string; basis: string; href?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  const body = (
    <Card className={`flex h-full flex-col gap-2 p-5 ${href ? 'transition-colors group-hover:border-slate-300 group-hover:bg-slate-50' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-slate-600">{label}</p>
        {href && <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-colors group-hover:text-brand-700" aria-hidden="true" />}
      </div>
      <div className="flex-1">{children}</div>
      {footer && <div className="text-xs text-slate-500">{footer}</div>}
      <p className="text-[11px] uppercase tracking-wide text-slate-400">{basis}</p>
    </Card>
  );
  return href ? (
    <Link href={href} className="group block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
      {body}
    </Link>
  ) : (
    body
  );
}

const actionClass =
  'inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-surface px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

export default async function FinanceHomePage({ searchParams }: { searchParams: SearchParams }) {
  // A failed read does not take the whole page down: its section is empty and one line on top says so.
  let incomplete = false;
  async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (errorStatus(e) !== 403) incomplete = true;
      return fallback;
    }
  }

  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];
  const access = financeAccess(permissions);
  // Sales and Academics have no Finance home; their work starts at Money in.
  if (!access.canDashboard) redirect(access.canSeeBills ? '/finance/money-in' : access.canReceivables ? '/finance/receivables' : '/finance/students');
  const canReadAccounts = permissions.includes('finance.account.read');
  const canApproveRecon = permissions.includes('finance.reconciliation.approve');

  const { period, from, to } = resolvePeriod(searchParams.period, searchParams.from, searchParams.to);
  const filters = { from, to, department: searchParams.department, accountId: searchParams.accountId };
  const [dashboard, chartData, txns] = await Promise.all([
    safe(() => financeApi.dashboard(filters), null as FinanceDashboard | null),
    safe(() => financeApi.dashboard({ ...filters, from: chartStart(from, to) }), null as FinanceDashboard | null),
    safe(() => financeApi.transactions({ ...filters, type: searchParams.type, status: searchParams.status, currency: searchParams.currency, limit: '25' }), null as { rows: TransactionRow[]; more: boolean } | null),
  ]);
  const txHeading = [
    TRANSACTION_TYPES.find((t) => t.value === searchParams.type)?.label ?? 'All types',
    TRANSACTION_STATUS_FILTERS.find((t) => t.value === searchParams.status)?.label ?? 'any status',
    describeRange(from, to),
  ].join(' · ');

  const waiting = access.canVerify ? await safe(() => financeApi.queue(), { data: [], pagination: { nextCursor: null, hasNextPage: false, limit: 50 } }) : null;
  const paymentItems: InboxItem[] = (waiting?.data ?? []).slice(0, 5).map((s) => ({
    key: `payment-${s.id}`,
    title: s.billChanged ? 'Verify payment (bill was edited)' : 'Verify payment',
    detail: `${[s.invoice.student.firstName, s.invoice.student.lastName].filter(Boolean).join(' ')} · ${s.invoice.businessId} · ${s.paymentMethod}`,
    amount: formatMoney(s.amountReceived, s.currency),
    href: '/finance/money-in/verify',
    action: 'Review',
  }));
  const morePayments = Math.max(0, (waiting?.data.length ?? 0) - paymentItems.length);

  // Expenses: ones to verify (not your own) and large ones waiting for a manager.
  const expensesWaiting = access.canVerifyExpense
    ? await safe(() => financeApi.expenses({ verification: 'PENDING_VERIFICATION', limit: '5' }), { data: [], pagination: { nextCursor: null, hasNextPage: false, limit: 5 } })
    : null;
  const expenseItems: InboxItem[] = (expensesWaiting?.data ?? [])
    .filter((e) => e.createdBy !== user?.id)
    .map((e) => ({
      key: `expense-${e.id}`,
      title: 'Verify expense',
      detail: `${e.payeeName ?? e.description} · ${e.businessId}`,
      amount: formatMoney(e.amount, e.currency),
      href: `/finance/money-out/${e.id}`,
      action: 'Review',
    }));
  const approvalCount = access.canApproveExpense
    ? (await safe(() => financeApi.expenseSummary(), [])).reduce((n, r) => n + r.awaitingApproval.count, 0)
    : 0;

  // Tutor statements, payroll runs and advances that wait on someone other than their preparer.
  const tutorWaiting = access.canReviewTutorPayments ? await safe(() => financeApi.tutorStatements({ status: 'PENDING_REVIEW', limit: '5' }), null) : null;
  const tutorItems: InboxItem[] = (tutorWaiting?.data ?? [])
    .filter((s) => s.preparedBy !== user?.id)
    .map((s) => ({
      key: `tutor-${s.id}`,
      title: 'Review tutor payment',
      detail: `${s.tutorName} · ${formatPeriod(s.period)}`,
      amount: formatMoney(s.totalAmount, s.currency),
      href: `/finance/money-out/tutors/${s.id}`,
      action: 'Review',
    }));
  const payrollWaiting = access.canFinalizePayroll ? await safe(() => financeApi.payrollRuns(), []) : [];
  const payrollItems: InboxItem[] = payrollWaiting
    .filter((r) => r.status === 'PENDING_REVIEW' && r.preparedBy !== user?.id)
    .map((r) => ({
      key: `payroll-${r.id}`,
      title: 'Review payroll',
      detail: `${formatPeriod(r.period)} · ${r.employees} ${r.employees === 1 ? 'person' : 'people'}`,
      amount: r.totals.map((t) => formatMoney(t.netPay, t.currency)).join(' + '),
      href: `/finance/money-out/payroll/${r.id}`,
      action: 'Review',
    }));
  const advancesWaiting = access.canApproveAdvance || access.canPayAdvance ? await safe(() => financeApi.advances(), []) : [];
  const advanceItems: InboxItem[] = advancesWaiting
    .filter((a) => (a.status === 'REQUESTED' && access.canApproveAdvance && a.requestedBy !== user?.id) || (a.status === 'APPROVED' && access.canPayAdvance))
    .map((a) => ({
      key: `advance-${a.id}`,
      title: a.status === 'REQUESTED' ? 'Approve salary advance' : 'Pay salary advance',
      detail: `${a.employeeName} · ${a.businessId}`,
      amount: formatMoney(a.amount, a.currency),
      href: '/finance/money-out/payroll/advances',
      action: a.status === 'REQUESTED' ? 'Review' : 'Pay',
    }));

  const refundsWaiting = access.canDecideRefund ? await safe(() => financeApi.refunds({ status: 'REQUESTED' }), []) : [];
  const refundItems: InboxItem[] = refundsWaiting
    .filter((r) => r.requestedBy !== user?.id)
    .map((r) => ({
      key: `refund-${r.id}`,
      title: 'Approve refund',
      detail: `${r.student.name} · ${r.businessId} · ${r.reason}`,
      amount: formatMoney(r.amount, r.currency),
      href: '/finance/money-out/refunds?status=REQUESTED',
      action: 'Review',
    }));

  // Money that is approved and only waits to be paid, and customers who are late.
  const obligations = dashboard?.obligations;
  const moneyText = (m: MoneyByCurrency) => Object.entries(m).filter(([, v]) => Number(v) !== 0).map(([c, v]) => formatMoney(v, c as Currency)).join(' + ');
  const payItems: InboxItem[] = [];
  if (access.canPayExpense && obligations) {
    if (Object.keys(obligations.refunds).length > 0)
      payItems.push({ key: 'refunds-to-pay', title: 'Pay approved refunds', detail: 'Approved refunds wait to be paid back to the parent', amount: moneyText(obligations.refunds), href: '/finance/money-out?verification=VERIFIED&payment=UNPAID&category=REFUNDS', action: 'Pay' });
    const other = dashboard.pending.expensesToPay;
    if (other > 0)
      payItems.push({ key: 'expenses-to-pay', title: `${plural(other, 'approved payment')} ready to pay`, detail: 'Expenses, tutor payments and payroll that are approved but not paid yet', amount: moneyText(obligations.total), href: '/finance/money-out?verification=VERIFIED&payment=UNPAID', action: 'Open' });
  }
  const overdueItems: InboxItem[] =
    access.canReceivables && dashboard && dashboard.pending.overdueBills > 0
      ? [{ key: 'overdue-bills', title: `${plural(dashboard.pending.overdueBills, 'customer payment')} overdue`, detail: 'Bills past their due date with money still owed', amount: moneyText(dashboard.receivables.overdue), href: '/finance/receivables', action: 'Follow up' }]
      : [];

  const [accounts, transfers, pendingReview, inProgress] = canReadAccounts
    ? await Promise.all([
        safe(() => financeApi.accounts({ status: 'ACTIVE' }), []),
        safe(() => financeApi.transfers('PENDING_CONFIRMATION'), { data: [], pagination: { nextCursor: null, hasNextPage: false, limit: 20 } }),
        safe(() => financeApi.statements('PENDING_REVIEW'), []),
        safe(() => financeApi.statements('IN_PROGRESS'), []),
      ])
    : [[], { data: [], pagination: { nextCursor: null, hasNextPage: false, limit: 20 } }, [], []];

  const inbox: InboxItem[] = [
    ...paymentItems,
    ...expenseItems,
    ...tutorItems,
    ...payrollItems,
    ...advanceItems,
    ...refundItems,
    ...(approvalCount > 0
      ? [{ key: 'expense-approvals', title: `${approvalCount} expense${approvalCount === 1 ? '' : 's'} need your approval`, detail: 'Large expenses wait for a manager before they can be paid', href: '/finance/money-out?verification=VERIFIED&payment=UNPAID', action: 'Open' }]
      : []),
    ...(morePayments > 0
      ? [{ key: 'more-payments', title: `${morePayments} more payment${morePayments === 1 ? '' : 's'} waiting`, detail: 'See the full list', href: '/finance/money-in/verify', action: 'Open' }]
      : []),
    ...payItems,
    ...overdueItems,
    ...pendingReview.map((s) => statementItem(s, canApproveRecon)),
    ...transfers.data.map(transferItem),
    ...inProgress.map((s) => statementItem(s, canApproveRecon)),
  ];

  // Currencies: those with any figure, narrowed by the Currency filter. AED and INR are never added together.
  const seen = new Set<string>(['AED']);
  if (dashboard) {
    for (const m of [dashboard.totals.revenue, dashboard.totals.moneyIn, dashboard.totals.expenses, dashboard.receivables.outstanding, dashboard.obligations.total]) for (const c of Object.keys(m)) seen.add(c);
    for (const t of dashboard.cash.totals) seen.add(t.currency);
  }
  const allCurrencies = [...seen].sort() as Currency[];
  const currencies = searchParams.currency && allCurrencies.includes(searchParams.currency as Currency) ? [searchParams.currency as Currency] : allCurrencies;
  const range = `from=${from}&to=${to}${searchParams.department ? `&department=${searchParams.department}` : ''}`;
  const cashMoney: MoneyByCurrency = Object.fromEntries((dashboard?.cash.totals ?? []).map((t) => [t.currency, t.total]));

  const quickActions: Array<{ key: string; node: React.ReactNode }> = [];
  if (access.canCreateBill) quickActions.push({ key: 'bill', node: <Link href="/finance/money-in/new" className={actionClass}><FilePlus2 className="h-4 w-4 text-brand-700" aria-hidden="true" />Create invoice</Link> });
  if (access.canSubmitPayment) quickActions.push({ key: 'income', node: <Link href="/finance/money-in" className={actionClass} title="Open the bill, then record the payment on it"><HandCoins className="h-4 w-4 text-brand-700" aria-hidden="true" />Record payment</Link> });
  if (access.canRecordExpense) quickActions.push({ key: 'expense', node: <Link href="/finance/money-out/new" className={actionClass}><Receipt className="h-4 w-4 text-brand-700" aria-hidden="true" />Record expense</Link> });
  if (access.canRequestRefund) quickActions.push({ key: 'refund', node: <Link href="/finance/money-in" className={actionClass} title="Open the bill, then ask for a refund on one of its payments"><Undo2 className="h-4 w-4 text-brand-700" aria-hidden="true" />Request refund</Link> });
  if (access.canPrepareTutorPayments) quickActions.push({ key: 'tutors', node: <Link href="/finance/money-out/tutors" className={actionClass}><GraduationCap className="h-4 w-4 text-brand-700" aria-hidden="true" />Tutor payments</Link> });
  if (access.canPreparePayroll) quickActions.push({ key: 'payroll', node: <Link href="/finance/money-out/payroll" className={actionClass}><Users className="h-4 w-4 text-brand-700" aria-hidden="true" />Run payroll</Link> });
  if (permissions.includes('finance.transfer.create') && accounts.length > 1)
    quickActions.push({
      key: 'transfer',
      node: (
        <NewTransferButton accounts={accounts} triggerClassName={actionClass} triggerLabel="Transfer funds" />
      ),
    });
  if (permissions.includes('finance.account.manage')) quickActions.push({ key: 'account', node: <Link href="/finance/accounts?new=1" className={actionClass}><Wallet className="h-4 w-4 text-brand-700" aria-hidden="true" />New account</Link> });

  const pending = dashboard?.pending;
  const pendingParts = pending
    ? [
        [pending.payments, 'payment', 'to verify'],
        [pending.expensesToVerify + pending.expensesToApprove, 'expense', 'to verify or approve'],
        [pending.expensesToPay, 'payment', 'to make'],
        [pending.tutors + pending.payroll, 'tutor or payroll run', 'to review'],
        [pending.refunds, 'refund', 'to decide'],
        [pending.reconciliations + pending.transfers, 'bank item', 'open'],
      ].filter(([n]) => (n as number) > 0)
    : [];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{greeting()}</h1>
          <p className="mt-1 text-sm text-slate-500">Here&apos;s what needs you in Finance today.</p>
        </div>
      </div>

      {incomplete && <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Some figures did not load. Refresh the page.</p>}

      {quickActions.length > 0 && (
        <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
          {quickActions.map((a) => (
            <React.Fragment key={a.key}>{a.node}</React.Fragment>
          ))}
        </nav>
      )}

      <section id="inbox" aria-labelledby="inbox-heading" className="scroll-mt-6 space-y-3">
        <h2 id="inbox-heading" className="flex items-center gap-2 text-base font-medium text-slate-900">
          Needs your action
          {inbox.length > 0 && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800">{inbox.length}</span>}
        </h2>

        {inbox.length === 0 ? (
          <Card className="flex items-center gap-3 p-5 text-sm text-slate-600">
            <CheckCircle2 className="h-5 w-5 text-brand-600" aria-hidden="true" />
            You&apos;re all caught up. Nothing is waiting on you.
          </Card>
        ) : (
          <ul className="space-y-2">
            {inbox.map((item) => (
              <li key={item.key}>
                <Link
                  href={item.href}
                  className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-surface px-4 py-3 transition-colors hover:border-slate-300 hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{item.title}</p>
                    <p className="truncate text-sm text-slate-500">{item.detail}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-4">
                    {item.amount && <span className="text-sm font-medium tabular-nums text-slate-900">{item.amount}</span>}
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-brand-700">
                      {item.action}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {dashboard && (
        <section aria-labelledby="overview-heading" className="space-y-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="overview-heading" className="text-base font-medium text-slate-900">Overview</h2>
              {access.canReports && (
                <Link href={`/finance/reports?${range}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
                  Full reports <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}
            </div>
            <DashboardFilters period={period} from={from} to={to} accounts={accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency }))} currencies={allCurrencies} />
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-medium text-slate-700">
              For the period <span className="font-normal text-slate-500">· {describeRange(from, to)}</span>
              {dashboard.account && <span className="font-normal text-slate-500"> · money in and out through {dashboard.account.name}</span>}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard label="Total revenue" basis="Bills issued in the period" href={access.canSeeBills ? '/finance/money-in' : undefined}>
                <Amounts money={dashboard.totals.revenue} currencies={currencies} />
              </SummaryCard>
              <SummaryCard label="Total collections" basis="Verified payments received" href={access.canReports ? `/finance/reports/records?kind=income&${range}` : undefined}>
                <Amounts money={dashboard.totals.moneyIn} currencies={currencies} />
              </SummaryCard>
              <SummaryCard label="Total expenses" basis="Verified expenses in the period" href={access.canReports ? `/finance/reports/records?kind=expenses&${range}` : undefined}>
                <Amounts money={dashboard.totals.expenses} currencies={currencies} />
              </SummaryCard>
              <SummaryCard label="Net operating result" basis="Revenue minus expenses" href={access.canReports ? `/finance/reports?${range}` : undefined}>
                <Amounts money={dashboard.totals.operatingResult} currencies={currencies} />
              </SummaryCard>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-medium text-slate-700">Right now <span className="font-normal text-slate-500">· as of today</span></h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard
                label="Outstanding receivables"
                basis="Customers still owe"
                href={access.canReceivables ? '/finance/receivables' : undefined}
                footer={Object.keys(dashboard.receivables.overdue).some((c) => currencies.includes(c as Currency) && Number(dashboard.receivables.overdue[c]) > 0) ? <>Overdue: <Amounts money={dashboard.receivables.overdue} currencies={currencies} size="sm" /></> : `${plural(dashboard.receivables.bills, 'open bill')}`}
              >
                <Amounts money={dashboard.receivables.outstanding} currencies={currencies} />
              </SummaryCard>
              <SummaryCard
                label="Outstanding obligations"
                basis="Approved, not paid yet"
                href={access.canReadExpenses ? '/finance/money-out?verification=VERIFIED&payment=UNPAID' : undefined}
                footer={
                  obligations && obligations.count > 0
                    ? [
                        Object.keys(obligations.payroll).length > 0 && `Payroll ${moneyText(obligations.payroll)}`,
                        Object.keys(obligations.tutors).length > 0 && `Tutors ${moneyText(obligations.tutors)}`,
                        Object.keys(obligations.refunds).length > 0 && `Refunds ${moneyText(obligations.refunds)}`,
                        Object.keys(obligations.expenses).length > 0 && `Expenses ${moneyText(obligations.expenses)}`,
                      ].filter(Boolean).join(' · ')
                    : 'Nothing approved is waiting to be paid'
                }
              >
                <Amounts money={dashboard.obligations.total} currencies={currencies} />
              </SummaryCard>
              <SummaryCard label={dashboard.account ? `Balance: ${dashboard.account.name}` : 'Cash and bank balance'} basis="Recorded balance" href={canReadAccounts ? (dashboard.account ? `/finance/accounts/${dashboard.account.id}` : '/finance/accounts') : undefined} footer={!dashboard.account && canReadAccounts ? plural(accounts.length, 'active account') : undefined}>
                {dashboard.cash.totals.length === 0 ? <p className="text-sm text-slate-500">No accounts yet.</p> : <Amounts money={cashMoney} currencies={currencies} />}
              </SummaryCard>
              <SummaryCard label="Pending finance items" basis="Waiting for verification, approval or payment" href="#inbox" footer={pendingParts.length > 0 ? pendingParts.map(([n, one, what]) => `${plural(n as number, one as string)} ${what as string}`).join(' · ') : 'Nothing is waiting'}>
                <p className="text-2xl font-semibold tabular-nums text-slate-900">{pending?.total ?? 0}</p>
              </SummaryCard>
            </div>
          </div>
        </section>
      )}

      {txns && <TransactionsList rows={txns.rows} more={txns.more} heading={txHeading} />}

      {chartData && (
        <section aria-labelledby="charts-heading" className="space-y-3">
          <h2 id="charts-heading" className="text-base font-medium text-slate-900">
            Trends <span className="text-sm font-normal text-slate-500">· {describeRange(chartData.range.from.slice(0, 10), to)}, by month</span>
          </h2>
          {currencies.map((c) => (
            <div key={c} className="grid gap-4 lg:grid-cols-2">
              <Card className="p-5">
                <MonthBars
                  title="Revenue vs expenses"
                  months={chartData.months}
                  currency={c}
                  series={[
                    { key: 'revenue', label: 'Revenue', fill: 'bg-brand-600' },
                    { key: 'expenses', label: 'Expenses', fill: 'bg-amber-500' },
                  ]}
                />
              </Card>
              <Card className="p-5">
                <MonthBars title="Monthly collections" months={chartData.months} currency={c} series={[{ key: 'moneyIn', label: 'Collections', fill: 'bg-sky-600' }]} />
              </Card>
              <Card className="p-5 lg:col-span-2">
                <CashFlowChart months={chartData.months} currency={c} />
              </Card>
            </div>
          ))}
        </section>
      )}

      {!dashboard && canReadAccounts && accounts.length === 0 && (
        <Card className="p-5 text-sm text-slate-600">
          No accounts yet. {permissions.includes('finance.account.manage') ? 'Add your first bank or cash account to get started.' : 'A Finance Manager can add the first account.'}
        </Card>
      )}
    </div>
  );
}
