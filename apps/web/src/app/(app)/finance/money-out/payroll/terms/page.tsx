import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatDate, formatMoney } from '@/lib/finance/format';

import { PayrollNav } from '../../../components/PayrollNav';
import { SetTermsButton } from '../../../components/PayrollPeopleActions';

export default async function SalaryTermsPage({ searchParams }: { searchParams: { search?: string } }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canReadPayroll) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see salary terms</h1>
        <p className="mt-2 text-sm text-slate-500">Ask HR or a Finance Manager if you need access.</p>
      </div>
    );
  }
  const employees = await financeApi.payrollEmployees(searchParams.search);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold text-slate-900">Salary terms</h1>
        <p className="text-sm text-slate-500">{access.canSetSalaryTerms ? 'HR sets what each person is paid. Finance reads it but cannot change it.' : 'Set by HR. Finance reads it but cannot change it.'}</p>
        <PayrollNav current="terms" canRuns={access.canReadPayroll} canTerms canAdvances={access.canReadAdvances || access.canRequestAdvance} />
      </div>

      <form method="get" role="search">
        <input
          type="search"
          name="search"
          defaultValue={searchParams.search ?? ''}
          placeholder="Search by name or employee number"
          aria-label="Search employees"
          className="h-10 w-72 rounded-md border border-slate-300 bg-surface px-3 text-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
      </form>

      {employees.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No active employees found.</Card>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5 text-right">Base</th>
                <th className="hidden px-4 py-2.5 text-right md:table-cell">Allowances</th>
                <th className="hidden px-4 py-2.5 text-right md:table-cell">Deductions</th>
                {access.canSetSalaryTerms && <th className="px-4 py-2.5" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3">
                    <Link href={`/finance/money-out/payroll/employees/${e.id}`} className="font-medium text-brand-700 hover:underline">{e.name}</Link>
                    <p className="text-xs text-slate-500">
                      {e.businessId} · {e.department}
                      {e.upcoming && ` · from ${formatDate(e.upcoming.effectiveFrom)}: ${formatMoney(e.upcoming.baseSalary, e.upcoming.currency)}`}
                    </p>
                  </td>
                  {e.current ? (
                    <>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-slate-900">{formatMoney(e.current.baseSalary, e.current.currency)}</td>
                      <td className="hidden whitespace-nowrap px-4 py-3 text-right text-slate-600 md:table-cell">{formatMoney(e.current.allowances, e.current.currency)}</td>
                      <td className="hidden whitespace-nowrap px-4 py-3 text-right text-slate-600 md:table-cell">{formatMoney(e.current.recurringDeductions, e.current.currency)}</td>
                    </>
                  ) : (
                    <td colSpan={3} className="px-4 py-3 text-right text-slate-400">No salary set yet</td>
                  )}
                  {access.canSetSalaryTerms && <td className="px-4 py-3 text-right"><SetTermsButton employee={e} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
