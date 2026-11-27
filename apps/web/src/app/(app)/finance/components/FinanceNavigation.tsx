'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';

/** Only screens that exist are listed. Money in, Money out, Students and Reports join as they are built. */
const ITEMS = [
  { name: 'Home', href: '/finance', exact: true },
  { name: 'Accounts', href: '/finance/accounts', exact: false },
];

export function FinanceNavigation() {
  const pathname = usePathname();
  return (
    <div className="flex items-center justify-between border-b border-slate-200">
      <nav className="-mb-px flex gap-6" aria-label="Finance">
        {ITEMS.map((item) => {
          const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition-colors',
                active ? 'border-brand-500 text-brand-700' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700',
              )}
            >
              {item.name}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
