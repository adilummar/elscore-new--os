import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatMoney, formatPeriod } from '@/lib/finance/format';

import { PayrollEntryEditor } from '../../../components/PayrollEntryEditor';
import { PayrollRunActions } from '../../../components/PayrollRunActions';
import { RunChip, RunPaymentChip, entryPayLabel } from '../../../components/PayrollStatus';
import { cn } from '@/lib/utils';
import { missingPage } from '@/lib/errors/refused';

export default async function PayrollRunPage({ params }: { params: { id: string } }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  let run;
  try {
    run = await financeApi.payrollRun(params.id);
  } catch (e) {
    missingPage(e);
  }
  const waiting = run.entries.flatMap((e) => e.items).filter((i) => i.approval === 'WAITING').length;
  const editable = access.canPreparePayroll && (run.status === 'PREPARING' || run.status === 'PENDING_REVIEW' || run.status === 'RETURNED');

  return (
    <div className="space-y-8">
      <div>
        <Link href="/finance/money-out/payroll" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Payroll
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold text-slate-900">{formatPeriod(run.period)}</h1>
              <RunChip run={run} />
              {run.payment && <RunPaymentChip status={run.payment.status} />}
            </div>
            <p className="mt-1 text-sm text-slate-500">{run.businessId} · {run.employees} {run.employees === 1 ? 'person' : 'people'} · net pay {run.totals.map((t) => formatMoney(t.netPay, t.currency)).join(' + ')}</p>
          </div>
          <PayrollRunActions
            runId={run.id}
            status={run.status}
            can={{ prepare: access.canPreparePayroll, finalize: access.canFinalizePayroll, canFinalizeThisRun: run.preparedBy !== user?.id }}
          />
        </div>
      </div>

      {run.status === 'RETURNED' && run.reviewNote && <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Sent back: {run.reviewNote}</p>}
      {run.status === 'CANCELLED' && run.cancelReason && <p role="status" className="rounded-md bg-slate-50 px-4 py-3 text-sm text-slate-700">Cancelled: {run.cancelReason}</p>}
      {waiting > 0 && (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {waiting} {waiting === 1 ? 'incentive, commission or overtime is' : 'incentives, commissions or overtime items are'} waiting for the Department Head&apos;s approval. The run cannot be finalized until each one is approved or turned down.
        </p>
      )}
      {run.status === 'PREPARING' && (
        <p role="status" className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          Being prepared. Add incentives, overtime and deductions, check advance recoveries, then send it to Finance for review.
        </p>
      )}
      {run.status === 'FINALIZED' && (
        <p role="status" className="rounded-md border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-slate-800">
          Finalized. Each person&apos;s pay is now an expense. Open it from the row below to pay it, in full or in parts.
          {run.payment && run.payment.byCurrency.length > 0 && (
            <span className="mt-1 block tabular-nums">
              Paid {run.payment.byCurrency.map((c) => formatMoney(c.paid, c.currency)).join(' + ')}, still to pay {run.payment.byCurrency.map((c) => formatMoney(c.remaining, c.currency)).join(' + ')}.
            </span>
          )}
        </p>
      )}

      <ul className="space-y-3">
        {run.entries.map((e) => {
          const pay = entryPayLabel(e);
          return (
            <li key={e.id} className="overflow-hidden rounded-lg border border-slate-200 bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <Link href={`/finance/money-out/payroll/employees/${e.employeeId}`} className="text-sm font-medium text-brand-700 hover:underline">{e.employeeName}</Link>
                  <p className="text-xs text-slate-500">
                    {e.employeeNumber} · base {formatMoney(e.baseSalary, e.currency)}
                    {Number(e.allowances) > 0 && ` + ${formatMoney(e.allowances, e.currency)} allowances`}
                    {Number(e.additions) > 0 && ` + ${formatMoney(e.additions, e.currency)} extras`}
                    {Number(e.deductions) > 0 && ` − ${formatMoney(e.deductions, e.currency)}`}
                    {Number(e.advanceRecovery) > 0 && ` − ${formatMoney(e.advanceRecovery, e.currency)} advance`}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-right">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{formatMoney(e.netPay, e.currency)}</p>
                    <p className={cn('text-xs font-medium', pay.tone)}>{pay.label}</p>
                  </div>
                  <div className="flex flex-col items-end gap-0.5 text-xs">
                    <Link href={`/finance/money-out/payroll/payslips/${e.id}`} className="font-medium text-brand-700 hover:underline">Payslip</Link>
                    {e.expense && <Link href={`/finance/money-out/${e.expense.id}`} className="font-medium text-brand-700 hover:underline">Pay</Link>}
                  </div>
                </div>
              </div>
              {(editable || e.items.length > 0 || Number(e.advanceOpen) > 0) && <PayrollEntryEditor runId={run.id} entry={e} editable={editable} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
