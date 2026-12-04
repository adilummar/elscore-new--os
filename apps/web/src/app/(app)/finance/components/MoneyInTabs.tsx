import * as React from 'react';
import Link from 'next/link';

/** Bills, Payments, Receipts and the verification queue: the views of Money in (Invoices & Receipts). */
export function MoneyInTabs({ active, canReadPayments, canVerify, waiting }: { active: 'bills' | 'payments' | 'receipts' | 'verify'; canReadPayments: boolean; canVerify: boolean; waiting: number }) {
  const tabs = [
    { key: 'bills', href: '/finance/money-in', label: 'Bills', show: true },
    { key: 'payments', href: '/finance/money-in/payments', label: 'Payments', show: canReadPayments },
    { key: 'receipts', href: '/finance/money-in/receipts', label: 'Receipts', show: true },
    { key: 'verify', href: '/finance/money-in/verify', label: 'Verify', show: canVerify },
  ].filter((t) => t.show);
  if (tabs.length < 2) return null;

  return (
    <nav aria-label="Money in views" className="border-b border-slate-200">
      <ul className="-mb-px flex gap-1 overflow-x-auto">
        {tabs.map((t) => {
          const current = t.key === active;
          return (
            <li key={t.key}>
              <Link
                href={t.href}
                aria-current={current ? 'page' : undefined}
                className={`inline-flex min-h-[44px] items-center gap-2 border-b-2 px-4 text-sm font-medium ${
                  current ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {t.label}
                {t.key === 'verify' && waiting > 0 && (
                  <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-brand-800">
                    {waiting}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
