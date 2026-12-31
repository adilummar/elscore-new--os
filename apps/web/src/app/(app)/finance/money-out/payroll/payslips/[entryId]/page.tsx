import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { financeApi } from '@/lib/finance/api';
import { formatMoney, formatPeriod } from '@/lib/finance/format';

import { PrintButton } from '../../../../components/PrintButton';
import { missingPage } from '@/lib/errors/refused';

export default async function PayslipPage({ params }: { params: { entryId: string } }) {
  let slip;
  try {
    slip = await financeApi.payslip(params.entryId);
  } catch (e) {
    missingPage(e);
  }
  const draft = slip.status !== 'FINALIZED';

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/finance/money-out/payroll" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Payroll
        </Link>
        <PrintButton />
      </div>

      <article className="space-y-6 rounded-lg border border-slate-200 bg-surface p-8 print:border-0 print:p-0">
        <header className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Payslip</h1>
            <p className="text-sm text-slate-500">El Score Academy · {formatPeriod(slip.period)}</p>
          </div>
          <p className="text-sm text-slate-500">{slip.runNumber}</p>
        </header>

        {draft && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">Draft. This payroll has not been finalized yet.</p>}

        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Employee</dt>
            <dd className="text-slate-900">{slip.employee.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Employee number</dt>
            <dd className="text-slate-900">{slip.employee.number}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Department</dt>
            <dd className="text-slate-900">{slip.employee.department}</dd>
          </div>
        </dl>

        <Section title="Earnings" rows={slip.earnings} currency={slip.currency} />
        {slip.deductions.length > 0 && <Section title="Deductions" rows={slip.deductions} currency={slip.currency} negative />}

        <div className="flex items-center justify-between border-t border-slate-200 pt-4">
          <p className="text-sm font-medium text-slate-900">Net pay</p>
          <p className="text-2xl font-semibold text-slate-900">{formatMoney(slip.netPay, slip.currency)}</p>
        </div>
        {Number(slip.advanceBalanceAfter) > 0 && (
          <p className="text-xs text-slate-500">Salary advance still to be taken back: {formatMoney(slip.advanceBalanceAfter, slip.currency)}</p>
        )}
      </article>
    </div>
  );
}

function Section({ title, rows, currency, negative }: { title: string; rows: Array<{ label: string; amount: string }>; currency: 'AED' | 'INR'; negative?: boolean }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium text-slate-900">{title}</h2>
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((r, i) => (
          <li key={`${r.label}-${i}`} className="flex items-center justify-between py-1.5">
            <span className="text-slate-600">{r.label}</span>
            <span className="text-slate-900">{negative ? '−' : ''}{formatMoney(r.amount, currency)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
