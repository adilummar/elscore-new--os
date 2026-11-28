import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';

import { HoursChip } from '../components/StudentBits';
import { RunAlertsButton } from '../components/StudentAccountActions';

interface SearchParams {
  search?: string;
  hours?: string;
  additionalBill?: string;
  page?: string;
}

export default async function StudentsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canStudentAccounts) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see student accounts</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  const page = await financeApi.studentAccounts({ ...searchParams, pageSize: '25' });
  const filtered = Boolean(searchParams.search || searchParams.hours || searchParams.additionalBill);
  const link = (n: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, page: String(n) })) if (v) q.set(k, v);
    return `/finance/students?${q.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Students</h1>
          <p className="mt-1 text-sm text-slate-500">Each student&apos;s bills, payments and hours in one place. Students who need attention come first.</p>
        </div>
        {access.canRunAlerts && <RunAlertsButton />}
      </div>

      <form method="get" className="flex flex-wrap items-center gap-3" role="search">
        <input
          type="search"
          name="search"
          defaultValue={searchParams.search ?? ''}
          placeholder="Student, parent or student number"
          aria-label="Search students"
          className="h-10 w-64 rounded-md border border-slate-300 bg-surface px-3 text-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
        <select name="hours" defaultValue={searchParams.hours ?? ''} aria-label="Hours" className="h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm">
          <option value="">Any hours balance</option>
          <option value="NEGATIVE">Over their hours</option>
          <option value="ZERO">No hours left</option>
          <option value="POSITIVE">Hours remaining</option>
        </select>
        <select name="additionalBill" defaultValue={searchParams.additionalBill ?? ''} aria-label="Extra hours" className="h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm">
          <option value="">Extra hours: any</option>
          <option value="BILL_MISSING">No bill for extra hours</option>
          <option value="EXCEPTION_APPROVED">Marked not chargeable</option>
        </select>
        <button type="submit" className="h-10 rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Apply</button>
        {filtered && <Link href="/finance/students" className="text-sm font-medium text-brand-700 hover:underline">Clear</Link>}
      </form>

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">{filtered ? 'Nothing matches' : 'No students with bills yet'}</h2>
          <p className="mt-2 text-sm text-slate-500">{filtered ? 'Try different filters.' : 'Students appear here once a bill has been created for them.'}</p>
        </Card>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Student</th>
                <th className="px-4 py-2.5">Hours</th>
                <th className="px-4 py-2.5 text-right">Owes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/finance/students/${s.id}`} className="font-medium text-brand-700 hover:underline">{s.name}</Link>
                    <p className="text-xs text-slate-500">{s.businessId}{s.parentName && ` · Parent: ${s.parentName}`}</p>
                  </td>
                  <td className="px-4 py-3">
                    <HoursChip hours={s.hours} />
                    <p className="mt-0.5 text-xs text-slate-500">{Number(s.hours.consumed)} used of {Number(s.hours.purchased)}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {s.outstanding.length === 0 ? (
                      <span className="text-slate-400">Nothing</span>
                    ) : (
                      s.outstanding.map((o) => (
                        <p key={o.currency} className={cn('font-medium', s.overdue ? 'text-red-700' : 'text-slate-900')}>{formatMoney(o.amount, o.currency)}</p>
                      ))
                    )}
                    {s.overdue && <p className="text-xs text-red-700">Overdue</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between text-sm text-slate-500">
        <span>{page.pagination.total} student{page.pagination.total === 1 ? '' : 's'}</span>
        <div className="flex gap-2">
          {page.pagination.page > 1 && <Link href={link(page.pagination.page - 1)} className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Previous</Link>}
          {page.pagination.hasNextPage && <Link href={link(page.pagination.page + 1)} className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Next</Link>}
        </div>
      </div>
    </div>
  );
}
