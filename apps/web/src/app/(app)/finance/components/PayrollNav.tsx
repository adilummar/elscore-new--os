import * as React from 'react';
import Link from 'next/link';

import { cn } from '@/lib/utils';

/** Small switcher between the parts of Payroll. Only the parts this person can use are shown. */
export function PayrollNav({ current, canRuns, canTerms, canAdvances }: { current: 'runs' | 'records' | 'terms' | 'advances'; canRuns: boolean; canTerms: boolean; canAdvances: boolean }) {
  const items = [
    ...(canRuns ? [{ key: 'runs', name: 'Pay runs', href: '/finance/money-out/payroll' }] : []),
    ...(canRuns ? [{ key: 'records', name: 'Employee pay', href: '/finance/money-out/payroll/records' }] : []),
    ...(canTerms ? [{ key: 'terms', name: 'Salary terms', href: '/finance/money-out/payroll/terms' }] : []),
    ...(canAdvances ? [{ key: 'advances', name: 'Advances', href: '/finance/money-out/payroll/advances' }] : []),
  ];
  if (items.length < 2) return null;
  return (
    <nav className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Payroll">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === current ? 'page' : undefined} className={cn('inline-flex min-h-[40px] items-center font-medium', i.key === current ? 'text-brand-700' : 'text-slate-500 hover:text-slate-700')}>
          {i.name}
        </Link>
      ))}
    </nav>
  );
}
