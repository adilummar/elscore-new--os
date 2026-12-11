'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';
import { businessTodayIso } from '@/lib/time';

/** Small shared pieces so every finance form looks and behaves the same. */

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && !error && <span className="block text-xs text-slate-500">{hint}</span>}
      {error && <span className="block text-xs text-accent-red">{error}</span>}
    </label>
  );
}

export const inputClass =
  'flex h-10 w-full rounded-md border border-slate-300 bg-surface px-3 text-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500';

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-slate-300 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded px-3 py-1.5 text-sm font-medium transition-colors',
            value === o.value ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      {message}
    </p>
  );
}

export const todayISO = () => businessTodayIso();

/** "1,250.5" -> "1250.50". Returns null if the text is not a valid positive amount. */
export function normaliseAmount(raw: string, { allowZero = false } = {}): string | null {
  const cleaned = raw.replace(/[,\s]/g, '');
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!allowZero && n <= 0) return null;
  return n.toFixed(2);
}

/** Whole cents from a decimal string such as "-1,250.5" (null if not a valid amount). Avoids float maths on money. */
export function toCents(raw: string): number | null {
  const cleaned = raw.replace(/[,\s]/g, '');
  if (!/^-?\d{1,12}(\.\d{1,2})?$/.test(cleaned)) return null;
  const negative = cleaned.startsWith('-');
  const [whole, frac = ''] = cleaned.replace('-', '').split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return negative ? -cents : cents;
}

export function fromCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
