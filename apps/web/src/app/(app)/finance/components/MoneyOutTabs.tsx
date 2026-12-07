'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';

export interface TabItem {
  name: string;
  href: string;
}

/** Second-level tabs inside Money out. Hidden when there is only one place to go. */
export function MoneyOutTabs({ tabs }: { tabs: TabItem[] }) {
  const pathname = usePathname();
  if (tabs.length < 2) return null;
  // Expenses owns /finance/money-out and everything under it except the other tabs.
  const others = tabs.slice(1).map((t) => t.href);
  const active = (t: TabItem, i: number) => (i === 0 ? !others.some((h) => pathname.startsWith(h)) : pathname.startsWith(t.href));
  return (
    <nav className="inline-flex rounded-md border border-slate-300 p-0.5" aria-label="Money out">
      {tabs.map((t, i) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={active(t, i) ? 'page' : undefined}
          className={cn('rounded px-3 py-1.5 text-sm font-medium', active(t, i) ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100')}
        >
          {t.name}
        </Link>
      ))}
    </nav>
  );
}
