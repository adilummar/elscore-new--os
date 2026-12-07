import * as React from 'react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';

import { MoneyOutTabs } from '../components/MoneyOutTabs';

export default async function MoneyOutLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  const tabs = [
    ...(access.canExpenses ? [{ name: 'Expenses', href: '/finance/money-out' }] : []),
    ...(access.canTutorPayments ? [{ name: 'Tutor payments', href: '/finance/money-out/tutors' }] : []),
    ...(access.canPayroll ? [{ name: 'Payroll', href: '/finance/money-out/payroll' }] : []),
    ...(access.canReadRefunds ? [{ name: 'Refunds', href: '/finance/money-out/refunds' }] : []),
  ];

  return (
    <div className="space-y-6">
      <MoneyOutTabs tabs={tabs} />
      {children}
    </div>
  );
}
