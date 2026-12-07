import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import type { ExpenseDepartment } from '@/lib/finance/expenses';

import { CreateExpenseForm } from '../../components/CreateExpenseForm';

const ALL: ExpenseDepartment[] = ['ADMINISTRATION', 'MARKETING', 'SALES', 'ACADEMICS', 'HR'];

export default async function NewExpensePage() {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canRecordExpense) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t record expenses</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  // Finance can record for any department. Everyone else can only submit Marketing or Administration spending.
  const departments: ExpenseDepartment[] = access.canFinanceRecordExpense ? ALL : ['MARKETING', 'ADMINISTRATION'];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/finance/money-out" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Money out
        </Link>
        <h1 className="mt-3 text-2xl font-semibold text-slate-900">{access.canFinanceRecordExpense ? 'Record an expense' : 'Submit an expense'}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {access.canFinanceRecordExpense ? 'Someone else in Finance verifies it before it can be paid.' : 'Finance checks it, then pays it.'}
        </p>
      </div>
      <CreateExpenseForm departments={departments} submitting={!access.canFinanceRecordExpense} />
    </div>
  );
}
