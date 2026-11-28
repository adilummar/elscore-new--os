import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';

import { CreateBillForm } from '../../components/CreateBillForm';

export default async function NewBillPage() {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canCreateBill) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t create bills</h1>
        <p className="mt-2 text-sm text-slate-500">Bills are created by Sales and Academics.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/finance/money-in" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Money in
        </Link>
        <h1 className="mt-3 text-2xl font-semibold text-slate-900">New bill</h1>
        <p className="mt-1 text-sm text-slate-500">Finance sees it as soon as you create it. Payments are added from the bill.</p>
      </div>
      <CreateBillForm departments={[...access.createDepartments]} />
    </div>
  );
}
