import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ChevronRight, Download, Info } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { describeRange, reportPeriods, reportRange } from '@/lib/finance/period';
import type { ExceptionsReport, ExchangeRate, MoneyByCurrency, ReportOverview, ReportRecord } from '@/lib/finance/reports';
import type { Currency, FinanceAccount } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

import { ExchangeRateForm } from '../components/ExchangeRateForm';
import { ListFilters, type FilterSelect } from '../components/ListFilters';
import { BarList, MonthlyChart, currenciesIn, titleCase } from '../components/ReportCharts';
import { Figure, MoneyLines, MonthTable, RecordTable, REPORT_TABS, ReportTabs, SOURCE_LABELS, type ReportTab } from '../components/ReportBits';
import { emptyIfRefused } from '@/lib/errors/refused';

const DEPARTMENTS = ['SALES', 'ACADEMICS', 'MARKETING', 'HR', 'ADMINISTRATION'];
const CATEGORIES = ['SALARIES', 'TUTOR_PAYMENTS', 'MARKETING', 'SOFTWARE', 'OFFICE', 'OPERATIONAL', 'REFUNDS', 'OTHER'];
const SOURCES = ['FINANCE', 'HR', 'ACADEMICS', 'MARKETING', 'ADMINISTRATION'];

interface SearchParams {
  tab?: string;
  period?: string;
  from?: string;
  to?: string;
  department?: string;
  account?: string;
  currency?: string;
  show?: string;
  category?: string;
  source?: string;
  status?: string;
}

/** Filters that every report shares, kept when moving between tabs. */
const SHARED = ['period', 'from', 'to', 'department', 'account', 'currency', 'show'] as const;

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];
  const access = financeAccess(permissions);
  if (!access.canReports) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see reports</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  const tab: ReportTab = (REPORT_TABS.find((t) => t.value === searchParams.tab)?.value ?? 'summary') as ReportTab;
  const range = reportRange(searchParams.period, searchParams.from, searchParams.to);
  const expenseScoped = tab === 'expenses' || tab === 'summary';
  const apiFilters = {
    from: range.from,
    to: range.to,
    department: searchParams.department,
    accountId: searchParams.account,
    currency: searchParams.currency,
    reportingCurrency: searchParams.show,
    // Category and source narrow expenses; they apply on the Expenses and Profitability reports.
    category: expenseScoped ? searchParams.category : undefined,
    source: expenseScoped ? searchParams.source : undefined,
  };

  const [report, accounts, exceptions] = await Promise.all([
    financeApi.reportOverview(apiFilters),
    financeApi.accounts().catch((e) => emptyIfRefused(e, [] as FinanceAccount[])),
    financeApi.reportExceptions(apiFilters).catch((e) => emptyIfRefused(e, null as ExceptionsReport | null)),
  ]);
  const from = report.range.from.slice(0, 10);
  const to = report.range.to.slice(0, 10);

  // Query for drill-down links: always explicit dates, in the API's own names.
  const drill = (extra: Record<string, string | undefined>) =>
    `/finance/reports/records?${new URLSearchParams(
      Object.entries({ ...apiFilters, from, to, reportingCurrency: undefined, tab, period: searchParams.period, ...extra }).filter(([, v]) => v) as Array<[string, string]>,
    ).toString()}`;
  const shared = new URLSearchParams(SHARED.flatMap((k) => (searchParams[k] ? [[k, searchParams[k] as string]] : [])) as Array<[string, string]>).toString();
  const exceptionCount = exceptions?.checks.reduce((s, c) => s + (c.count > 0 ? 1 : 0), 0) ?? 0;

  const selects: FilterSelect[] = [
    { name: 'department', label: 'Department', allLabel: 'All departments', options: DEPARTMENTS.map((d) => ({ value: d, label: titleCase(d) })) },
    { name: 'account', label: 'Account', allLabel: 'All accounts', options: accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` })) },
    { name: 'currency', label: 'Currency', allLabel: 'AED and INR', options: ['AED', 'INR'].map((c) => ({ value: c, label: `${c} only` })) },
    { name: 'show', label: 'Also show total in', allLabel: 'No conversion', options: ['AED', 'INR'].map((c) => ({ value: c, label: c })) },
    ...(expenseScoped
      ? [
          { name: 'category', label: 'Expense category', allLabel: 'All categories', options: CATEGORIES.map((c) => ({ value: c, label: titleCase(c) })) },
          { name: 'source', label: 'Raised by', allLabel: 'Any module', options: SOURCES.map((s) => ({ value: s, label: SOURCE_LABELS[s] })) },
        ]
      : []),
    ...(tab === 'receivables'
      ? [{ name: 'status', label: 'Bill status', allLabel: 'All open bills', options: [{ value: 'UNPAID', label: 'Unpaid' }, { value: 'PARTIALLY_PAID', label: 'Partially paid' }, { value: 'OVERDUE', label: 'Overdue' }] }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Reports</h1>
          <p className="mt-1 text-sm text-slate-500">
            {describeRange(from, to)}. Official totals count verified records only; anything waiting is shown on its own. AED and INR stay separate.
          </p>
        </div>
        <a
          href={`/web-api/finance/reports/export/months?${new URLSearchParams(Object.entries({ ...apiFilters, from, to }).filter(([, v]) => v) as Array<[string, string]>).toString()}`}
          className="inline-flex h-10 items-center gap-1.5 rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Months (CSV)
        </a>
      </div>

      <ListFilters label="Report filters" dateLabel="Period" periods={reportPeriods()} anyDateLabel="Last 6 months" selects={selects} />

      <ReportTabs current={tab} query={shared} exceptionCount={exceptionCount} />

      {report.consolidated && tab !== 'cash' && <Consolidated report={report} />}

      {tab === 'summary' && <Summary report={report} drill={drill} />}
      {tab === 'income' && <Income report={report} drill={drill} />}
      {tab === 'expenses' && <Expenses report={report} drill={drill} />}
      {tab === 'cash' && (
        <div className="space-y-6">
          <Cash report={report} canSetRates={permissions.includes('finance.exchange-rate.manage')} rates={await financeApi.exchangeRates().catch((e) => emptyIfRefused(e, [] as ExchangeRate[]))} />
          <BorrowingFigures report={report} />
          <ExchangeFigures report={report} />
        </div>
      )}
      {tab === 'people' && <People report={report} drill={drill} canPayroll={access.canReadPayroll} />}
      {tab === 'receivables' && (
        <Receivables
          report={report}
          drill={drill}
          status={searchParams.status}
          bills={await financeApi.reportRecords({ ...apiFilters, from, to, kind: 'receivables', status: searchParams.status, limit: '50' }).then((r) => r.rows).catch((e) => emptyIfRefused(e, [] as ReportRecord[]))}
          canOpen={access.canReceivables}
        />
      )}
      {tab === 'refunds' && <Refunds report={report} drill={drill} department={searchParams.department} />}
      {tab === 'departments' && <Departments report={report} drill={drill} />}
      {tab === 'exceptions' && <Exceptions exceptions={exceptions} drill={drill} />}
    </div>
  );
}

type Drill = (extra: Record<string, string | undefined>) => string;

function Section({ title, children, action, description }: { title: string; children: React.ReactNode; action?: React.ReactNode; description?: string }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-medium text-slate-900">{title}</h2>
          {description && <p className="text-sm text-slate-500">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex gap-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function Consolidated({ report }: { report: ReportOverview }) {
  const c = report.consolidated!;
  const rc = c.reportingCurrency;
  return (
    <Card className="space-y-2 p-5">
      <p className="text-sm font-medium text-slate-900">Everything converted into {rc}</p>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3 lg:grid-cols-6">
        {[
          ['Billed', c.billed],
          ['Collected', c.moneyIn],
          ['Expenses incurred', c.expenses],
          ['Paid out', c.cashPaid],
          ['Collected less expenses', c.result],
          ['Billed less expenses', c.billedResult],
        ].map(([label, v]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className={cn('font-semibold tabular-nums', Number(v) < 0 ? 'text-red-700' : 'text-slate-900')}>{formatMoney(v, rc)}</dd>
          </div>
        ))}
      </dl>
      <RateLine conversions={c.conversions} missing={c.missingRates} target={rc} />
    </Card>
  );
}

function RateLine({ conversions, missing, target }: { conversions: Array<{ currency: string; rate: string; rateDate: string }>; missing: string[]; target: string }) {
  if (conversions.length === 0 && missing.length === 0) return <p className="text-xs text-slate-500">No conversion was needed.</p>;
  return (
    <p className="text-xs text-slate-500">
      {conversions.map((r) => `1 ${r.currency} = ${Number(r.rate).toFixed(4)} ${target} (rate of ${formatDate(r.rateDate)})`).join(' · ')}
      {missing.length > 0 && (
        <span className="font-medium text-red-700">
          {conversions.length > 0 && ' · '}
          No {missing.join(' or ')} rate is set, so {missing.join(' and ')} {missing.length === 1 ? 'is' : 'are'} left out. Add one on the Cash &amp; bank report.
        </span>
      )}
    </p>
  );
}

// ── Profitability ───────────────────────────────────────────────────────────

function Summary({ report, drill }: { report: ReportOverview; drill: Drill }) {
  const t = report.totals;
  const currencies = currenciesIn(report);
  return (
    <div className="space-y-6">
      <Section title="Four different measures" description="Billed is not collected, and an expense incurred is not money paid. Each is counted on its own.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Figure label="Income billed" amounts={t.billed} hint="Bills issued in the period, paid or not" href={drill({ kind: 'billed' })} />
          <Figure label="Money collected" amounts={t.moneyIn} hint="Verified collections" href={drill({ kind: 'income' })} />
          <Figure label="Expenses incurred" amounts={t.expenses} hint="Verified expenses, by expense date" href={drill({ kind: 'expenses' })} />
          <Figure label="Money paid out" amounts={t.cashPaid} hint="Payments that left an account" href={drill({ kind: 'cash-out' })} />
        </div>
      </Section>

      <Section title="Result for the period">
        <div className="grid gap-4 sm:grid-cols-2">
          <Figure label="Collected less expenses incurred" amounts={t.result} tone="result" hint="Cash in against costs. This is the main result." />
          <Figure label="Billed less expenses incurred" amounts={t.billedResult} tone="result" hint="What was earned on paper against costs, before collection." />
        </div>
        <Card className="space-y-2 p-4 text-sm text-slate-600">
          <p className="font-medium text-slate-900">How this is worked out</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Collections count on the day they were received, once Finance verified them. Expenses count on their expense date, once verified, paid or not.</li>
            <li>Salaries are net pay and tutor payments are their approved statements. Both arrive as expenses, so they are already in.</li>
            <li>Approved refunds are expenses too (category Refunds), so they are already taken off.</li>
            <li>
              <strong className="font-medium text-slate-800">Left out:</strong> payments and expenses waiting for verification (shown below), rejected or cancelled records, reversed collections and payments, transfers between our own accounts, and salary advances until they are taken back from pay.
            </li>
            <li>Amounts in different currencies are never added together unless you pick a currency to convert into.</li>
          </ul>
        </Card>
      </Section>

      <Section title="Waiting, not in the totals" description="These become part of the figures above only once Finance verifies them.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Figure
            label={`Payments waiting for verification (${report.pending.collectionCount})`}
            amounts={report.pending.collections}
            tone="pending"
            hint="Submitted with a payment date in this period"
            href={report.pending.collectionCount ? drill({ kind: 'pending-collections' }) : undefined}
          />
          <Figure
            label={`Expenses waiting for verification (${report.pending.expenseCount})`}
            amounts={report.pending.expenses}
            tone="pending"
            hint="Dated in this period"
            href={report.pending.expenseCount ? drill({ kind: 'pending-expenses' }) : undefined}
          />
        </div>
      </Section>

      {currencies.length > 0 ? (
        <Section title="Month by month">
          {currencies.map((c) => (
            <Card key={c} className="p-5">
              <MonthlyChart report={report} currency={c} />
            </Card>
          ))}
        </Section>
      ) : (
        <Card className="p-8 text-center text-sm text-slate-500">Nothing was collected or spent in this period.</Card>
      )}
    </div>
  );
}

// ── Income & collection ─────────────────────────────────────────────────────

function Income({ report, drill }: { report: ReportOverview; drill: Drill }) {
  const t = report.totals;
  const currencies = Array.from(new Set(report.months.flatMap((m) => [...Object.keys(m.billed), ...Object.keys(m.moneyIn)]))).sort() as Currency[];
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Billed" amounts={t.billed} hint="Bills issued in the period" href={drill({ kind: 'billed' })} />
        <Figure label="Collected" amounts={t.moneyIn} hint="Verified collections" href={drill({ kind: 'income' })} />
        <Figure label="Still to collect" amounts={report.receivables.outstanding} tone="alert" hint={`${report.receivables.bills} open bill${report.receivables.bills === 1 ? '' : 's'}, as of today`} href={drill({ kind: 'receivables' })} />
        <Figure
          label={`Waiting for verification (${report.pending.collectionCount})`}
          amounts={report.pending.collections}
          tone="pending"
          hint="Not counted as collected yet"
          href={report.pending.collectionCount ? drill({ kind: 'pending-collections' }) : undefined}
        />
      </div>
      {report.refunds.approvedCount > 0 && (
        <Note>
          Refunds approved in this period: <MoneyLines amounts={report.refunds.approved} className="inline-flex" />. Collected after refunds: <MoneyLines amounts={report.refunds.netMoneyIn} className="inline-flex" />.
        </Note>
      )}
      {currencies.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No bills were issued and nothing was collected in this period.</Card>
      ) : (
        currencies.map((c) => (
          <MonthTable
            key={c}
            caption={`${c}: billed and collected by month`}
            months={report.months}
            currency={c}
            columns={[
              { label: 'Billed', value: (m) => m.billed },
              { label: 'Collected', value: (m) => m.moneyIn },
              { label: 'Collected less billed', value: (m) => String(Number(m.moneyIn[c] ?? 0) - Number(m.billed[c] ?? 0)), strong: true },
            ]}
          />
        ))
      )}
      <Note>Collected can be higher than billed in a month when older bills are paid. Still to collect is as of today, whatever period is chosen.</Note>
    </div>
  );
}

// ── Expenses ────────────────────────────────────────────────────────────────

function Expenses({ report, drill }: { report: ReportOverview; drill: Drill }) {
  const t = report.totals;
  const currencies = Array.from(new Set(report.months.flatMap((m) => [...Object.keys(m.expenses), ...Object.keys(m.cashPaid)]))).sort() as Currency[];
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Expenses incurred" amounts={t.expenses} hint="Verified, by expense date" href={drill({ kind: 'expenses' })} />
        <Figure label="Paid out" amounts={t.cashPaid} hint="Payments made in the period" href={drill({ kind: 'cash-out' })} />
        <Figure label="Incurred, not paid yet" amounts={t.expensesUnpaid} tone="alert" hint="Part of this period's expenses still to pay" />
        <Figure
          label={`Waiting for verification (${report.pending.expenseCount})`}
          amounts={report.pending.expenses}
          tone="pending"
          hint="Not counted yet"
          href={report.pending.expenseCount ? drill({ kind: 'pending-expenses' }) : undefined}
        />
      </div>

      {currencies.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No expenses in this period.</Card>
      ) : (
        <>
          {currencies.map((c) => (
            <MonthTable
              key={c}
              caption={`${c}: incurred and paid by month`}
              months={report.months}
              currency={c}
              columns={[
                { label: 'Incurred', value: (m) => m.expenses },
                { label: 'Paid out', value: (m) => m.cashPaid },
              ]}
            />
          ))}
          <div className="grid gap-6 lg:grid-cols-3">
            <Breakdown title="By category" currencies={currencies} rows={report.expenseByCategory.map((r) => ({ key: r.category, label: titleCase(r.category), amounts: r.amounts }))} href={(k, c) => drill({ kind: 'expenses', category: k, currency: c })} />
            <Breakdown title="By department" currencies={currencies} rows={report.departments.filter((d) => Object.keys(d.expenses).length).map((d) => ({ key: d.department, label: titleCase(d.department), amounts: d.expenses }))} href={(k, c) => drill({ kind: 'expenses', department: k, currency: c })} />
            <Breakdown title="By source" currencies={currencies} rows={report.expenseBySource.map((r) => ({ key: r.source, label: SOURCE_LABELS[r.source] ?? titleCase(r.source), amounts: r.amounts }))} href={(k, c) => drill({ kind: 'expenses', source: k, currency: c })} />
          </div>
          <Note>Source is the team that raised the expense: Finance, HR (payroll), Academics (tutor payments), Marketing or Administration.</Note>
        </>
      )}
    </div>
  );
}

function Breakdown({ title, currencies, rows, href }: { title: string; currencies: Currency[]; rows: Array<{ key: string; label: string; amounts: MoneyByCurrency }>; href: (key: string, currency: string) => string }) {
  return (
    <Card className="space-y-4 p-5">
      <h3 className="text-sm font-medium text-slate-900">{title}</h3>
      {currencies.map((c) => {
        const list = rows.filter((r) => Number(r.amounts[c] ?? 0) > 0).map((r) => ({ label: r.label, amount: Number(r.amounts[c]), href: href(r.key, c) })).sort((a, b) => b.amount - a.amount);
        if (list.length === 0) return null;
        return (
          <div key={c} className="space-y-2">
            {currencies.length > 1 && <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{c}</p>}
            <BarList currency={c} rows={list} />
          </div>
        );
      })}
    </Card>
  );
}

// ── Cash & bank ─────────────────────────────────────────────────────────────

function Cash({ report, canSetRates, rates }: { report: ReportOverview; canSetRates: boolean; rates: ExchangeRate[] }) {
  const accounts = report.cash.accounts ?? [];
  const currencies = Array.from(new Set(accounts.map((a) => a.currency))).sort();
  return (
    <div className="space-y-6">
      <p className="text-sm text-slate-600">Balances at the end of {formatDate(report.range.to)}, worked out from every recorded movement up to that day.</p>
      {accounts.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No accounts match these filters.</Card>
      ) : (
        currencies.map((c) => {
          const group = accounts.filter((a) => a.currency === c);
          const total = group.reduce((s, a) => s + Number(a.balance), 0);
          return (
            <div key={c} className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
              <table className="w-full min-w-[520px] text-sm">
                <caption className="px-4 pt-3 text-left text-sm font-medium text-slate-900">{c} accounts</caption>
                <thead className="text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-2">Account</th>
                    <th scope="col" className="px-4 py-2">Type</th>
                    <th scope="col" className="px-4 py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {group.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5">
                        <Link href={`/finance/accounts/${a.id}`} className="font-medium text-brand-700 hover:underline">{a.name}</Link>
                        <span className="block text-xs text-slate-500">
                          {a.businessId}
                          {a.status === 'INACTIVE' && ' · inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{a.type === 'BANK' ? a.institution || 'Bank' : 'Cash'}{a.country && ` · ${a.country}`}</td>
                      <td className={cn('whitespace-nowrap px-4 py-2.5 text-right tabular-nums', Number(a.balance) < 0 ? 'text-red-700' : 'text-slate-900')}>{formatMoney(a.balance, a.currency)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
                  <tr>
                    <th scope="row" colSpan={2} className="px-4 py-2 text-left text-slate-900">Total {c}</th>
                    <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-slate-900">{formatMoney(total, c)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          );
        })
      )}

      {report.cash.consolidated && (
        <Card className="space-y-1 p-5">
          <p className="text-sm text-slate-500">All accounts in {report.cash.consolidated.reportingCurrency}</p>
          <p className="text-2xl font-semibold tabular-nums text-slate-900">{formatMoney(report.cash.consolidated.total, report.cash.consolidated.reportingCurrency)}</p>
          <RateLine conversions={report.cash.consolidated.conversions} missing={report.cash.consolidated.missingRates} target={report.cash.consolidated.reportingCurrency} />
        </Card>
      )}
      {!report.cash.consolidated && currencies.length > 1 && <Note>Pick a currency under “Also show total in” to see all accounts as one figure.</Note>}

      <Section title="Exchange rates" description="Used only for converted totals and transfers between currencies. Recorded amounts never change.">
        <Card className="space-y-4 p-5">
          {canSetRates ? <ExchangeRateForm /> : <p className="text-sm text-slate-500">Ask a Finance Manager to enter rates.</p>}
          {rates.length === 0 ? (
            <p className="text-sm text-slate-500">No rates entered yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead className="text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="py-2 pr-4">For the date</th>
                    <th scope="col" className="py-2 pr-4">Rate</th>
                    <th scope="col" className="py-2">Entered</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rates.slice(0, 10).map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-4 text-slate-700">{formatDate(r.rateDate)}</td>
                      <td className="py-2 pr-4 tabular-nums text-slate-900">1 {r.fromCurrency} = {Number(r.rate)} {r.toCurrency}</td>
                      <td className="py-2 text-slate-500">{formatDate(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </Section>
    </div>
  );
}

// ── Payroll & tutor cost ────────────────────────────────────────────────────

function People({ report, drill, canPayroll }: { report: ReportOverview; drill: Drill; canPayroll: boolean }) {
  const p = report.peopleCost;
  const currencies = Array.from(new Set(report.months.flatMap((m) => [...Object.keys(m.salaries), ...Object.keys(m.tutors), ...Object.keys(m.advanceRecovered)]))).sort() as Currency[];
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Employee salaries (net)" amounts={p.salaries} hint="What employees were paid" href={drill({ kind: 'expenses', category: 'SALARIES' })} />
        <Figure label="Advances taken back" amounts={p.advanceRecovered} hint="Recovered from pay this period" />
        <Figure label="Full salary cost" amounts={p.salaryCostBeforeRecovery} hint="Net pay plus advances taken back" />
        <Figure label="Tutor payments" amounts={p.tutors} hint="Approved tutor statements" href={drill({ kind: 'expenses', category: 'TUTOR_PAYMENTS' })} />
      </div>
      {currencies.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No salaries or tutor payments in this period.</Card>
      ) : (
        currencies.map((c) => (
          <MonthTable
            key={c}
            caption={`${c}: people cost by month`}
            months={report.months}
            currency={c}
            columns={[
              { label: 'Salaries (net)', value: (m) => m.salaries },
              { label: 'Advances taken back', value: (m) => m.advanceRecovered },
              { label: 'Tutor payments', value: (m) => m.tutors },
              { label: 'Total', value: (m) => String(Number(m.salaries[c] ?? 0) + Number(m.advanceRecovered[c] ?? 0) + Number(m.tutors[c] ?? 0)) },
            ]}
          />
        ))
      )}
      <Note>
        Salaries count in the month of their payroll expense, tutor payments in the month of their approved statement. An advance is paid out earlier, so it is added back when it is taken from pay.
        {canPayroll && (
          <>
            {' '}
            <Link href="/finance/money-out/payroll/records" className="font-medium text-brand-700 hover:underline">Employee pay records</Link>
          </>
        )}
      </Note>
    </div>
  );
}

// ── Receivables ─────────────────────────────────────────────────────────────

function Receivables({ report, drill, status, bills, canOpen }: { report: ReportOverview; drill: Drill; status?: string; bills: ReportRecord[]; canOpen: boolean }) {
  const r = report.receivables;
  return (
    <div className="space-y-6">
      <p className="text-sm text-slate-600">Open student bills as of today, whatever period is chosen.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label={`All open bills (${r.bills})`} amounts={r.outstanding} hint="Still to collect" href={drill({ kind: 'receivables' })} />
        <Figure label={`Unpaid (${r.unpaidBills})`} amounts={r.unpaid} hint="Nothing paid yet" href={drill({ kind: 'receivables', status: 'UNPAID' })} />
        <Figure label={`Partially paid (${r.partiallyPaidBills})`} amounts={r.partiallyPaid} hint="Balance left on part-paid bills" href={drill({ kind: 'receivables', status: 'PARTIALLY_PAID' })} />
        <Figure label={`Overdue (${r.overdueBills})`} amounts={r.overdue} tone="alert" hint="Past the due date" href={drill({ kind: 'receivables', status: 'OVERDUE' })} />
      </div>

      {r.byDepartment.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[420px] text-sm">
            <caption className="px-4 pt-3 text-left text-sm font-medium text-slate-900">By department</caption>
            <thead className="text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2">Department</th>
                <th scope="col" className="px-4 py-2 text-right">Still to collect</th>
                <th scope="col" className="px-4 py-2 text-right">Of which overdue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {r.byDepartment.map((d) => (
                <tr key={d.department}>
                  <th scope="row" className="px-4 py-2 text-left font-medium text-slate-800">{titleCase(d.department)}</th>
                  <td className="px-4 py-2 text-right"><MoneyLines amounts={d.outstanding} className="items-end text-slate-800" /></td>
                  <td className="px-4 py-2 text-right"><MoneyLines amounts={d.overdue} className="items-end text-red-700" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Section
        title={status === 'UNPAID' ? 'Unpaid bills' : status === 'PARTIALLY_PAID' ? 'Partially paid bills' : status === 'OVERDUE' ? 'Overdue bills' : 'Open bills'}
        description="Oldest due date first."
        action={canOpen ? <Link href="/finance/receivables" className="text-sm font-medium text-brand-700 hover:underline">Work on receivables</Link> : undefined}
      >
        <RecordTable rows={bills} empty="No open bills match." amountLabel="Still to collect" />
        {bills.length >= 50 && (
          <Link href={drill({ kind: 'receivables', status })} className="inline-flex min-h-[40px] items-center text-sm font-medium text-brand-700 hover:underline">See all of them</Link>
        )}
      </Section>
    </div>
  );
}

// ── Borrowing & lending ─────────────────────────────────────────────────────

/** Money borrowed or lent moves cash but is a debt, not income or an expense, so it is shown here and never in the result. */
function BorrowingFigures({ report }: { report: ReportOverview }) {
  const b = report.borrowing;
  if (!b) return null;
  return (
    <Section
      title="Borrowing & lending"
      description="Money borrowed or lent changes account balances, but it is not income or an expense, so it is not in the result. Owed now is at the end of the period."
      action={<Link href="/finance/borrowing" className="text-sm font-medium text-brand-700 hover:underline">See borrowing &amp; lending</Link>}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Figure label="Borrowed (money in)" amounts={b.borrowed.received} hint="Received in this period" />
        <Figure label="Paid back (money out)" amounts={b.borrowed.repaid} hint="Repaid in this period" />
        <Figure label={`We owe now (${b.borrowed.openCount})`} amounts={b.borrowed.owedNow} tone="alert" hint="A debt of the company" />
        <Figure label="Lent (money out)" amounts={b.lent.paidOut} hint="Given in this period" />
        <Figure label="Received back (money in)" amounts={b.lent.repaid} hint="Returned in this period" />
        <Figure label={`Owed to us now (${b.lent.openCount})`} amounts={b.lent.owedNow} tone="result" hint="Money others still have to return" />
      </div>
    </Section>
  );
}

// ── Exchange gains & losses ─────────────────────────────────────────────────

/** Realised exchange gains and losses on currency transfers: not income or an expense, so not in the result. */
function ExchangeFigures({ report }: { report: ReportOverview }) {
  const x = report.exchange;
  if (!x || x.measured + x.unmeasured === 0) return null;
  return (
    <Section
      title="Exchange gains & losses"
      description="Currency transfers measured against the exchange rate on file for the transfer day, in the currency received. Bank fees are expenses; this difference is kept out of income, expenses and the result."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Figure label="Gains" amounts={x.gain} tone="result" hint={`${x.measured} transfer${x.measured === 1 ? '' : 's'} measured`} />
        <Figure label="Losses" amounts={x.loss} tone="alert" hint="Received less than the rate on file" />
        <Figure label="Net" amounts={x.net} hint={x.unmeasured ? `${x.unmeasured} with no rate on file, not measured` : 'Gains less losses'} />
      </div>
    </Section>
  );
}

// ── Refunds & adjustments ───────────────────────────────────────────────────

function Refunds({ report, drill, department }: { report: ReportOverview; drill: Drill; department?: string }) {
  const f = report.refunds;
  const a = report.adjustments;
  return (
    <div className="space-y-6">
      <Section title="Refunds" action={<Link href={drill({ kind: 'refunds' })} className="text-sm font-medium text-brand-700 hover:underline">See refunds</Link>}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Figure label={`Approved (${f.approvedCount})`} amounts={f.approved} hint="Decided in this period" />
          <Figure label="Paid out" amounts={f.paidOut} hint="Refund money sent in this period" />
          <Figure label={`Waiting for a decision (${f.waitingCount})`} amounts={f.waiting} tone="pending" hint="Not counted yet" />
          <Figure label="Collected after refunds" amounts={f.netMoneyIn} tone="result" hint={f.rejectedCount ? `${f.rejectedCount} rejected in this period` : 'Collected less approved refunds'} />
        </div>
      </Section>

      <Section
        title="Reversals"
        description="Collections, payments and entries that were cancelled by an opposite entry. Each keeps its reason."
        action={a.reversalCount + a.adjustmentCount > 0 ? <Link href={drill({ kind: 'adjustments' })} className="text-sm font-medium text-brand-700 hover:underline">See every correction</Link> : undefined}
      >
        {a.reversals.length === 0 ? (
          <Card className="p-6 text-center text-sm text-slate-500">No reversals in this period.</Card>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2">What was reversed</th>
                  <th scope="col" className="px-4 py-2 text-right">Count</th>
                  <th scope="col" className="px-4 py-2 text-right">Money put back</th>
                  <th scope="col" className="px-4 py-2 text-right">Money taken back</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {a.reversals.map((r) => (
                  <tr key={r.source}>
                    <th scope="row" className="px-4 py-2 text-left font-medium text-slate-800">{SOURCE_LABELS[r.source] ?? titleCase(r.source)}</th>
                    <td className="px-4 py-2 text-right tabular-nums text-slate-700">{r.count}</td>
                    <td className="px-4 py-2 text-right"><MoneyLines amounts={r.moneyIn} className="items-end text-slate-800" /></td>
                    <td className="px-4 py-2 text-right"><MoneyLines amounts={r.moneyOut} className="items-end text-slate-800" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Authorised adjustments" description="Entries a reviewer approved while reconciling a bank statement, such as a bank fee found on the statement.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Figure label={`Adjustments in (${a.adjustmentCount})`} amounts={a.adjustmentsIn} hint="Added to account balances" />
          <Figure label="Adjustments out" amounts={a.adjustmentsOut} hint="Taken off account balances" />
        </div>
      </Section>
      <Note>
        Corrections are made in the original module, never in a report.
        {department && ' Reversals and adjustments are not split by department, so the department filter does not narrow them.'}
      </Note>
    </div>
  );
}

// ── Departments ─────────────────────────────────────────────────────────────

function Departments({ report, drill }: { report: ReportOverview; drill: Drill }) {
  const rows = report.departments;
  return (
    <div className="space-y-4">
      {rows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No activity in this period.</Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2">Department</th>
                <th scope="col" className="px-4 py-2 text-right">Collected</th>
                <th scope="col" className="px-4 py-2 text-right">Expenses incurred</th>
                <th scope="col" className="px-4 py-2 text-right">Collected less expenses</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((d) => {
                const result: MoneyByCurrency = {};
                for (const c of new Set([...Object.keys(d.income), ...Object.keys(d.expenses)])) result[c] = String(Number(d.income[c] ?? 0) - Number(d.expenses[c] ?? 0));
                const ownsIncome = d.department === 'SALES' || d.department === 'ACADEMICS';
                return (
                  <tr key={d.department}>
                    <th scope="row" className="px-4 py-2.5 text-left font-medium text-slate-800">{d.department === 'UNASSIGNED' ? 'No department' : titleCase(d.department)}</th>
                    <td className="px-4 py-2.5 text-right">
                      {Object.keys(d.income).length && ownsIncome ? (
                        <Link href={drill({ kind: 'income', department: d.department })} className="hover:underline">
                          <MoneyLines amounts={d.income} className="items-end text-slate-800" />
                        </Link>
                      ) : Object.keys(d.income).length ? (
                        <MoneyLines amounts={d.income} className="items-end text-slate-800" />
                      ) : (
                        <span className="text-slate-400">{ownsIncome ? '-' : 'No income'}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {Object.keys(d.expenses).length && d.department !== 'UNASSIGNED' ? (
                        <Link href={drill({ kind: 'expenses', department: d.department })} className="hover:underline">
                          <MoneyLines amounts={d.expenses} className="items-end text-slate-800" />
                        </Link>
                      ) : (
                        <MoneyLines amounts={d.expenses} className="items-end text-slate-800" />
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium"><MoneyLines amounts={result} className="items-end text-slate-900" tone="negative-red" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Note>Income belongs to the department that issued the bill, which is only Sales or Academics. Other departments show their costs only. Bills with no department appear as “No department”.</Note>
    </div>
  );
}

// ── Exceptions ──────────────────────────────────────────────────────────────

function Exceptions({ exceptions, drill }: { exceptions: ExceptionsReport | null; drill: Drill }) {
  if (!exceptions) return <Card className="p-8 text-center text-sm text-slate-500">The data checks could not be run. Try again.</Card>;
  const found = exceptions.checks.filter((c) => c.count > 0);
  const clear = exceptions.checks.filter((c) => c.count === 0);
  return (
    <div className="space-y-6">
      <p className="text-sm text-slate-600">Records that are missing something, do not agree, or look unusual. Fix each one in the module it came from; the report updates by itself.</p>
      {found.length === 0 ? (
        <Card className="flex items-center gap-3 p-6 text-sm text-slate-700">
          <CheckCircle2 className="h-5 w-5 text-brand-600" aria-hidden="true" />
          Every check passed for these filters.
        </Card>
      ) : (
        <ul className="space-y-2">
          {found.map((c) => (
            <li key={c.check}>
              <Link
                href={drill({ kind: 'exception', check: c.check })}
                className="flex min-h-[56px] items-center gap-3 rounded-lg border border-amber-200 bg-amber-50/50 px-4 py-3 hover:bg-amber-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-900">{c.label}</span>
                  <span className="block text-xs text-slate-600">{c.help}</span>
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-sm font-semibold tabular-nums text-amber-800 ring-1 ring-inset ring-amber-600/20">
                  {c.count}
                  {c.more && '+'}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {clear.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-medium text-slate-900">Passed</h2>
          <ul className="grid gap-x-6 gap-y-1 text-sm text-slate-600 sm:grid-cols-2">
            {clear.map((c) => (
              <li key={c.check} className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                {c.label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
