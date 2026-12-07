import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatMoney, formatPeriod } from '@/lib/finance/format';

import { PayrollNav } from '../../components/PayrollNav';
import { RunChip, RunPaymentChip } from '../../components/PayrollStatus';
import { PreparePayrollForm } from '../../components/PreparePayrollForm';

export default async function PayrollPage() {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canPayroll) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see payroll</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }
  // Someone who only handles advances goes straight to them.
  const runs = access.canReadPayroll ? await financeApi.payrollRuns() : [];
  const now = new Date();
  const defaultPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold text-slate-900">Payroll</h1>
        <p className="text-sm text-slate-500">Monthly salaries. Finalizing a run sends each employee&apos;s pay to Expenses to be paid.</p>
        <PayrollNav current="runs" canRuns={access.canReadPayroll} canTerms={access.canSetSalaryTerms || access.canReadPayroll} canAdvances={access.canReadAdvances || access.canRequestAdvance} />
      </div>

      {access.canPreparePayroll && <PreparePayrollForm defaultPeriod={defaultPeriod} />}

      {runs.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">No pay runs yet</h2>
          <p className="mt-2 text-sm text-slate-500">HR sets salary terms first, then a month can be prepared.</p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Month</th>
                <th className="px-4 py-2.5 text-right">People</th>
                <th className="px-4 py-2.5 text-right">Net pay</th>
                <th className="px-4 py-2.5">Payroll status</th>
                <th className="px-4 py-2.5">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runs.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/finance/money-out/payroll/${r.id}`} className="font-medium text-brand-700 hover:underline">{formatPeriod(r.period)}</Link>
                    <p className="text-xs text-slate-500">{r.businessId}</p>
                  </td>
                  <td className="px-4 py-3 text-right text-slate-600">{r.employees}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-slate-900">{r.totals.map((t) => formatMoney(t.netPay, t.currency)).join(' + ')}</td>
                  <td className="px-4 py-3"><RunChip run={r} /></td>
                  <td className="px-4 py-3">{r.payment ? <RunPaymentChip status={r.payment.status} /> : <span className="text-xs text-slate-500">Not final yet</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
