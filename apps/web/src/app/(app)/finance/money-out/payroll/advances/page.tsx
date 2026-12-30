import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatDate, formatMoney } from '@/lib/finance/format';
import type { AdvanceState } from '@/lib/finance/payroll';
import { cn } from '@/lib/utils';

import { PayrollNav } from '../../../components/PayrollNav';
import { AdvanceActions, RequestAdvanceButton } from '../../../components/PayrollPeopleActions';
import { emptyIfRefused } from '@/lib/errors/refused';

const STATUS: Record<AdvanceState, { label: string; tone: string }> = {
  REQUESTED: { label: 'To approve', tone: 'bg-amber-100 text-amber-800' },
  APPROVED: { label: 'To pay', tone: 'bg-blue-100 text-blue-800' },
  PAID: { label: 'Paid out', tone: 'bg-brand-100 text-brand-800' },
  REJECTED: { label: 'Rejected', tone: 'bg-slate-100 text-slate-500' },
};

export default async function AdvancesPage() {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canReadAdvances) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see salary advances</h1>
        <p className="mt-2 text-sm text-slate-500">Ask HR or a Finance Manager if you need access.</p>
      </div>
    );
  }

  const [advances, employees, accounts] = await Promise.all([
    financeApi.advances(),
    access.canRequestAdvance ? financeApi.payrollEmployees().catch((e) => emptyIfRefused(e, [])) : Promise.resolve([]),
    access.canPayAdvance ? financeApi.accounts({ status: 'ACTIVE' }).catch((e) => emptyIfRefused(e, [])) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold text-slate-900">Salary advances</h1>
          <p className="text-sm text-slate-500">Money paid before payday. It is not a salary expense; payroll takes it back.</p>
          <PayrollNav current="advances" canRuns={access.canReadPayroll} canTerms={access.canSetSalaryTerms || access.canReadPayroll} canAdvances />
        </div>
        {access.canRequestAdvance && employees.length > 0 && <RequestAdvanceButton employees={employees} />}
      </div>

      {advances.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No advances yet.</Card>
      ) : (
        <ul className="space-y-3">
          {advances.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-surface px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  {a.employeeName} · {formatMoney(a.amount, a.currency)}
                  <span className={cn('ml-3 rounded-full px-2 py-0.5 text-xs font-semibold', STATUS[a.status].tone)}>{STATUS[a.status].label}</span>
                </p>
                <p className="text-xs text-slate-500">
                  {a.businessId} · {a.reason} · asked {formatDate(a.createdAt)}
                  {a.status === 'PAID' && ` · ${formatMoney(a.recovered, a.currency)} taken back, ${formatMoney(a.outstanding, a.currency)} still open`}
                  {a.decisionNote && ` · ${a.decisionNote}`}
                </p>
                {a.status === 'PAID' && a.paidAt && (
                  <p className="text-xs text-slate-500">
                    Paid {formatDate(a.paidAt)}
                    {a.paymentMethod && ` by ${a.paymentMethod.toLowerCase()}`}
                    {a.paymentReference ? ` · ref ${a.paymentReference}` : ' · no reference recorded'}
                  </p>
                )}
                <Link href={`/finance/money-out/payroll/employees/${a.employeeId}`} className="text-xs font-medium text-brand-700 hover:underline">Salary history</Link>
              </div>
              <AdvanceActions advance={a} accounts={accounts} currentUserId={user?.id ?? ''} can={{ approve: access.canApproveAdvance, pay: access.canPayAdvance }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
