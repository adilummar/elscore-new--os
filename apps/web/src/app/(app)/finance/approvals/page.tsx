import * as React from 'react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import type { VariablePayApproval } from '@/lib/finance/payroll';

import { VariablePayList } from './VariablePayList';

/** Department Head: incentives, commissions and overtime for their department's employees, waiting for approval. */
export default async function PayApprovalsPage() {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);
  if (!access.canApproveVariablePay) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">Only Department Heads approve variable pay</h1>
      </div>
    );
  }

  let items: VariablePayApproval[] = [];
  let error: string | null = null;
  try {
    items = await financeApi.variablePayApprovals();
  } catch (e) {
    error = e instanceof Error ? e.message : 'Could not load approvals';
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Pay approvals</h1>
        <p className="mt-1 text-sm text-slate-500">
          Incentives, commissions and overtime added to your department&apos;s payroll. Approve each one, or turn it down with a reason
          and it comes off the pay. Finance cannot finalize the payroll until every one is decided.
        </p>
      </div>
      {error ? <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p> : <VariablePayList items={items} />}
    </div>
  );
}
