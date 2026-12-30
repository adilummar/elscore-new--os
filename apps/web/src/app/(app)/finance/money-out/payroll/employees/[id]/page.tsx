import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatDate, formatMoney, formatPeriod } from '@/lib/finance/format';
import type { SalaryHistory } from '@/lib/finance/payroll';

import { RunChip, RunPaymentChip } from '../../../../components/PayrollStatus';
import { businessTodayIso } from '@/lib/time';
import { missingPage } from '@/lib/errors/refused';
import { plainWords } from '@/lib/plain-words';

const ADVANCE_LABELS: Record<SalaryHistory['advances'][number]['status'], string> = {
  REQUESTED: 'Requested',
  APPROVED: 'Approved, not paid',
  PAID: 'Paid',
  REJECTED: 'Rejected',
};

export default async function SalaryHistoryPage({ params }: { params: { id: string } }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);
  if (!access.canReadPayroll) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see payroll</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  let h: SalaryHistory;
  try {
    h = await financeApi.salaryHistory(params.id);
  } catch (e) {
    missingPage(e);
  }

  const today = businessTodayIso();
  const currentTerms = h.terms.find((t) => t.effectiveFrom.slice(0, 10) <= today) ?? null;
  const openAdvances = h.advances.filter((a) => Number(a.outstanding) > 0);

  return (
    <div className="space-y-8">
      <div>
        <Link href="/finance/money-out/payroll/records" className="inline-flex min-h-[40px] items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Employee pay
        </Link>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">{h.name}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {h.businessId} · {h.department}
          {h.employmentStatus !== 'ACTIVE' && ` · ${h.employmentStatus.toLowerCase().replace(/_/g, ' ')}`}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Current base salary" value={currentTerms ? formatMoney(currentTerms.baseSalary, currentTerms.currency) : 'Not set'} hint={currentTerms ? `From ${formatDate(currentTerms.effectiveFrom)}` : 'HR sets it under Salary terms'} />
        <Tile label="Payroll months" value={String(h.payroll.length)} />
        <Tile
          label="Advance still open"
          value={openAdvances.length ? openAdvances.map((a) => formatMoney(a.outstanding, a.currency)).join(' + ') : 'None'}
          alert={openAdvances.length > 0}
          hint={openAdvances.length ? 'Taken back in coming payroll' : undefined}
        />
      </div>

      <section aria-labelledby="history-payroll" className="space-y-3">
        <h2 id="history-payroll" className="text-base font-medium text-slate-900">Payroll by month</h2>
        {h.payroll.length === 0 ? (
          <Card className="p-6 text-center text-sm text-slate-500">No payroll for this employee yet.</Card>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5">Period</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Gross</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Deductions</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Advance</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Net pay</th>
                  <th scope="col" className="px-4 py-2.5">Status</th>
                  <th scope="col" className="px-4 py-2.5">Payments</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {h.payroll.map((p) => (
                  <tr key={p.entryId} className="align-top">
                    <td className="px-4 py-3">
                      <Link href={`/finance/money-out/payroll/${p.runId}`} className="font-medium text-brand-700 hover:underline">{formatPeriod(p.period)}</Link>
                      <Link href={`/finance/money-out/payroll/payslips/${p.entryId}`} className="block text-xs font-medium text-brand-700 hover:underline">Payslip</Link>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{formatMoney(p.gross, p.currency)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{formatMoney(p.deductions, p.currency)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{formatMoney(p.advanceRecovery, p.currency)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">{formatMoney(p.netPay, p.currency)}</td>
                    <td className="space-y-1 px-4 py-3">
                      <RunChip run={{ status: p.runStatus }} />
                      <span className="block"><RunPaymentChip status={p.paymentStatus} /></span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {p.payments.length === 0 ? (
                        <span className="text-slate-500">None yet</span>
                      ) : (
                        p.payments.map((pay, i) => (
                          <span key={i} className="block tabular-nums">
                            {formatDate(pay.paidAt)} · {formatMoney(pay.amount, p.currency)} · {plainWords(pay.method)}
                            {pay.reference && ` · ref ${pay.reference}`}
                          </span>
                        ))
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="history-advances" className="space-y-3">
        <h2 id="history-advances" className="text-base font-medium text-slate-900">Salary advances</h2>
        {h.advances.length === 0 ? (
          <Card className="p-6 text-center text-sm text-slate-500">No advances.</Card>
        ) : (
          <ul className="space-y-3">
            {h.advances.map((a) => (
              <li key={a.id} className="rounded-lg border border-slate-200 bg-surface px-4 py-3 text-sm">
                <p className="font-medium text-slate-900">
                  {formatMoney(a.amount, a.currency)} · {a.businessId}
                  <span className="ml-2 inline-flex rounded-full bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-500/20">{ADVANCE_LABELS[a.status]}</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{a.reason}</p>
                {a.status === 'PAID' && (
                  <p className="mt-1 text-xs tabular-nums text-slate-600">
                    Paid {a.paidAt ? formatDate(a.paidAt) : ''}
                    {a.paymentMethod && ` by ${a.paymentMethod.toLowerCase()}`}
                    {a.paymentReference ? ` · ref ${a.paymentReference}` : ' · no reference recorded'}
                    {' · '}
                    {formatMoney(a.recovered, a.currency)} taken back
                    {a.recoveries.length > 0 && ` (${a.recoveries.map((r) => `${formatPeriod(r.period)} ${formatMoney(r.amount, a.currency)}`).join(', ')})`}
                    {Number(a.outstanding) > 0 && <span className="font-medium text-red-700"> · {formatMoney(a.outstanding, a.currency)} still open</span>}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="history-terms" className="space-y-3">
        <h2 id="history-terms" className="text-base font-medium text-slate-900">Salary terms set by HR</h2>
        {h.terms.length === 0 ? (
          <Card className="p-6 text-center text-sm text-slate-500">No salary terms yet.</Card>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5">From</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Base</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Allowances</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Recurring deductions</th>
                  <th scope="col" className="px-4 py-2.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {h.terms.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 text-slate-700">
                      {formatDate(t.effectiveFrom)}
                      {t === currentTerms && <span className="ml-2 text-xs font-medium text-brand-700">Current</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-900">{formatMoney(t.baseSalary, t.currency)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{formatMoney(t.allowances, t.currency)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{formatMoney(t.recurringDeductions, t.currency)}</td>
                    <td className="px-4 py-3 text-slate-600">{t.note ?? <span className="text-slate-500">None</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Tile({ label, value, hint, alert }: { label: string; value: string; hint?: string; alert?: boolean }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${alert ? 'text-red-700' : 'text-slate-900'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
