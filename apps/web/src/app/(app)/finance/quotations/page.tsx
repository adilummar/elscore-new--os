import * as React from 'react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';

import { FinanceQuotations } from './FinanceQuotations';

export default async function FinanceQuotationsPage() {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canQuotations) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see quotations</h1>
        <p className="mt-2 text-sm text-slate-500">Ask an administrator if you need access.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Quotations</h1>
        <p className="mt-1 text-sm text-slate-500">
          Quotations Sales and Mentors sent to Finance. Each one came with a payment: verifying that payment accepts the quotation. Quotations they did not send are not shown.
        </p>
      </div>
      <FinanceQuotations canVerify={access.canVerify} />
    </div>
  );
}
