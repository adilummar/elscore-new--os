import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeApi } from '@/lib/finance/api';

import { ImportStatementForm } from '../../../../components/ImportStatementForm';
import { missingPage } from '@/lib/errors/refused';

export default async function ImportStatementPage({ params }: { params: { id: string } }) {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];

  if (!permissions.includes('finance.reconciliation.manage')) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t import statements</h1>
        <p className="mt-2 text-sm text-slate-500">Ask a Finance Manager if you need access.</p>
      </div>
    );
  }

  let account;
  try {
    account = await financeApi.account(params.id);
  } catch (e) {
    missingPage(e);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href={`/finance/accounts/${params.id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {account.name}
        </Link>
        <h1 className="mt-3 text-2xl font-semibold text-slate-900">Import a bank statement</h1>
        <p className="mt-1 text-sm text-slate-500">
          We&apos;ll match it against what&apos;s recorded in {account.name}. Nothing changes until you confirm each match.
        </p>
      </div>
      <ImportStatementForm accountId={params.id} currency={account.currency} />
    </div>
  );
}
