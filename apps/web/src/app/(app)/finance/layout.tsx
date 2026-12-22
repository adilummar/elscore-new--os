import * as React from 'react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';

import { FinanceNavigation } from './components/FinanceNavigation';

export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canEnter) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">Finance isn&apos;t available for your role</h1>
        <p className="mt-2 text-sm text-slate-500">Ask an administrator if you need access.</p>
      </div>
    );
  }

  const items = [
    ...(access.canDashboard ? [{ name: 'Home', href: '/finance', exact: true }] : []),
    ...(access.canSeeBills ? [{ name: 'Money in', href: '/finance/money-in', exact: false }] : []),
    ...(access.canExpenses || access.canTutorPayments || access.canPayroll || access.canReadRefunds ? [{ name: 'Money out', href: '/finance/money-out', exact: false }] : []),
    ...(access.canQuotations ? [{ name: 'Quotations', href: '/finance/quotations', exact: false }] : []),
    ...(access.canReceivables ? [{ name: 'Receivables', href: '/finance/receivables', exact: false }] : []),
    ...(access.canStudentAccounts ? [{ name: 'Students', href: '/finance/students', exact: false }] : []),
    ...(access.canReadBorrowing ? [{ name: 'Borrowing & lending', href: '/finance/borrowing', exact: false }] : []),
    ...(access.canReports ? [{ name: 'Reports', href: '/finance/reports', exact: false }] : []),
    ...(access.canAccounts ? [{ name: 'Accounts', href: '/finance/accounts', exact: false }] : []),
    ...(access.canApproveVariablePay ? [{ name: 'Pay approvals', href: '/finance/approvals', exact: false }] : []),
    ...(access.canManageTeam ? [{ name: 'Team', href: '/finance/team', exact: false }] : []),
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <FinanceNavigation items={items} />
      {children}
    </div>
  );
}
