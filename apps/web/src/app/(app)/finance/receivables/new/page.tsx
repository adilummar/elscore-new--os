import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';

import { CreateUnbilledForm } from '../../components/CreateUnbilledForm';

export default async function NewUnbilledPage() {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canRecordUnbilled) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t add unbilled amounts</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/finance/receivables" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Receivables
        </Link>
        <h1 className="mt-3 text-2xl font-semibold text-slate-900">Add an unbilled amount</h1>
        <p className="mt-1 text-sm text-slate-500">For money a student owes that has no bill yet. Once a bill exists, close this and follow up on the bill.</p>
      </div>
      <CreateUnbilledForm />
    </div>
  );
}
