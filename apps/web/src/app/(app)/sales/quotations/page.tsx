import * as React from 'react';

import { getSession } from '@/lib/api/auth';

import { QuotationChecks } from './QuotationChecks';

export default async function SalesQuotationsPage() {
  const user = await getSession();
  const permissions = user?.permissions ?? [];
  const isHead = permissions.includes('lead.reassign');
  if (!isHead && !permissions.includes('quotation.create')) {
    return <p className="py-16 text-center text-sm text-slate-600">You do not have access to quotations.</p>;
  }
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Quotations</h1>
      <QuotationChecks own={!isHead} />
    </div>
  );
}
