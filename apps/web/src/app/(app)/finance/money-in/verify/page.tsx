import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';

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
        <Link href="/finance/money-in" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Money in
        </Link>
        <h1 className="mt-3 text-2xl font-semibold text-slate-900">Verify payments</h1>
        <p className="mt-1 text-sm text-slate-500">Check each payment against its proof, then pick the account that received the money. Nothing counts until you verify it.</p>
      </div>

      {queue.data.length === 0 ? (
        <Card className="flex items-center gap-3 p-6 text-sm text-slate-600">
          <CheckCircle2 className="h-5 w-5 text-brand-600" aria-hidden="true" />
          No payments are waiting. You&apos;re all caught up.
        </Card>
      ) : (
        <VerifyQueue items={queue.data} accounts={accounts} currentUserId={user?.id ?? ''} />
      )}
    </div>
  );
}
