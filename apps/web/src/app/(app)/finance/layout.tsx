import * as React from 'react';

import { getSession } from '@/lib/api/auth';

import { FinanceNavigation } from './components/FinanceNavigation';

export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  const permissions: string[] = user?.permissions ?? [];
  const canSee = permissions.includes('finance.dashboard.read') || permissions.includes('finance.account.read');

  if (!canSee) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">Finance isn&apos;t available for your role</h1>
        <p className="mt-2 text-sm text-slate-500">Ask an administrator if you need access.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <FinanceNavigation />
      {children}
    </div>
  );
}
