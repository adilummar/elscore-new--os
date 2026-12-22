import * as React from 'react';
import { CheckCircle2 } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';

import { MoneyInTabs } from '../../components/MoneyInTabs';
import { VerifyQueue } from '../../components/VerifyQueue';

export default async function VerifyPaymentsPage() {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canVerify) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t verify payments</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  const [queue, accounts] = await Promise.all([financeApi.queue(), financeApi.accounts({ status: 'ACTIVE' }).catch(() => [])]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Money in</h1>
        <p className="mt-1 text-sm text-slate-500">Bills and the payments against them.</p>
      </div>

      <MoneyInTabs active="verify" canReadPayments={access.canReadPayments} canVerify={access.canVerify} waiting={queue.data.length} />

      <p className="text-sm text-slate-600">Check each payment against its proof, then pick the account that received the money. Nothing counts until you verify it. Verifying a quotation&apos;s first payment also accepts the quotation and enrols the student.</p>

      {/* Always mounted, so what the last check did stays on screen when the queue empties. */}
      <VerifyQueue items={queue.data} accounts={accounts} currentUserId={user?.id ?? ''} />
      {queue.data.length === 0 && (
        <Card className="flex items-center gap-3 p-6 text-sm text-slate-600">
          <CheckCircle2 className="h-5 w-5 text-brand-600" aria-hidden="true" />
          No payments are waiting. You&apos;re all caught up.
        </Card>
      )}
    </div>
  );
}
