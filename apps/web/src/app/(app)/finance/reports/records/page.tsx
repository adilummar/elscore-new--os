import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Download } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatMoney } from '@/lib/finance/format';
import { describeRange } from '@/lib/finance/period';
import type { RecordKind } from '@/lib/finance/reports';
import type { Currency } from '@/lib/finance/types';

import { titleCase } from '../../components/ReportCharts';
import { RecordTable, SOURCE_LABELS } from '../../components/ReportBits';

const TITLES: Record<RecordKind, string> = {
  income: 'Collections',
  expenses: 'Expenses incurred',
  'cash-out': 'Payments out',
  billed: 'Bills issued',
  receivables: 'Open bills',
  refunds: 'Refunds',
  adjustments: 'Reversals and adjustments',
  'pending-expenses': 'Expenses waiting for verification',
  'pending-collections': 'Payments waiting for verification',
  exception: 'Records to check',
};

const CHECK_TITLES: Record<string, string> = {
  'missing-rate': 'Exchange rate missing or old',
  'stale-submissions': 'Payments waiting more than 3 days',
  'unreconciled-accounts': 'Bank accounts not reconciled for last month',
  'reconciliation-differences': 'Entries marked Difference',
  'bills-without-department': 'Bills without a department',
  'overpaid-bills': 'Overpaid bills',
  'expenses-without-evidence': 'Verified expenses without evidence',
  'payments-without-reference': 'Non-cash payments without a reference',
  'old-unpaid-expenses': 'Expenses unpaid after 30 days',
};

const STATUS_TITLES: Record<string, string> = { UNPAID: 'Unpaid bills', PARTIALLY_PAID: 'Partially paid bills', OVERDUE: 'Overdue bills' };

/** Query fields the records API accepts; anything else in the address is for the way back. */
const API_KEYS = ['from', 'to', 'department', 'accountId', 'currency', 'category', 'source', 'kind', 'status', 'check'];

export default async function ReportRecordsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);
  if (!access.canReports) {
    return <div className="mx-auto max-w-xl py-16 text-center text-sm text-slate-500">You can&apos;t see reports.</div>;
  }
  const kind: RecordKind = (Object.keys(TITLES) as RecordKind[]).includes(searchParams.kind as RecordKind) ? (searchParams.kind as RecordKind) : 'income';
  const apiParams = Object.fromEntries(API_KEYS.map((k) => [k, k === 'kind' ? kind : searchParams[k]]).filter(([, v]) => v)) as Record<string, string>;
  const { rows } = await financeApi.reportRecords({ ...apiParams, kind });

  // Back to the same report with the same filters, in the report page's own names.
  const back = new URLSearchParams(
    Object.entries({
      tab: searchParams.tab,
      period: searchParams.period,
      from: searchParams.period === 'custom' ? searchParams.from : undefined,
      to: searchParams.period === 'custom' ? searchParams.to : undefined,
      department: searchParams.department,
      account: searchParams.accountId,
      currency: searchParams.currency,
    }).filter(([, v]) => v) as Array<[string, string]>,
  ).toString();

  const title = kind === 'exception' ? CHECK_TITLES[searchParams.check ?? ''] ?? TITLES.exception : kind === 'receivables' && searchParams.status ? STATUS_TITLES[searchParams.status] ?? TITLES.receivables : TITLES[kind];
  const total: Record<string, number> = {};
  for (const r of rows) if (r.amount && r.currency) total[r.currency] = (total[r.currency] ?? 0) + Number(r.amount);
  const asOfToday = kind === 'receivables' || kind === 'exception';

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/finance/reports${back ? `?${back}` : ''}`} className="inline-flex min-h-[40px] items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Reports
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
          <a
            href={`/web-api/finance/reports/export/records?${new URLSearchParams(apiParams).toString()}`}
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download CSV
          </a>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          {asOfToday && kind === 'receivables' ? 'As of today' : searchParams.from && searchParams.to ? describeRange(searchParams.from, searchParams.to) : 'Last 6 months'}
          {searchParams.department && ` · ${titleCase(searchParams.department)}`}
          {searchParams.category && ` · ${titleCase(searchParams.category)}`}
          {searchParams.source && ` · raised by ${SOURCE_LABELS[searchParams.source] ?? searchParams.source}`}
          {searchParams.currency && ` · ${searchParams.currency} only`}
          {rows.length >= 100 && ' · showing the latest 100; the download has up to 5,000'}
        </p>
        {Object.keys(total).length > 0 && (
          <p className="mt-2 text-sm text-slate-700">
            {rows.length} record{rows.length === 1 ? '' : 's'}, totalling{' '}
            {Object.entries(total).map(([c, v], i) => (
              <span key={c} className="font-semibold tabular-nums text-slate-900">
                {i > 0 && ' and '}
                {formatMoney(v, c as Currency)}
              </span>
            ))}
            . Open a record to see or correct it in its own module.
          </p>
        )}
      </div>
      <RecordTable rows={rows} empty="No records match." amountLabel={kind === 'receivables' ? 'Still to collect' : 'Amount'} />
    </div>
  );
}
