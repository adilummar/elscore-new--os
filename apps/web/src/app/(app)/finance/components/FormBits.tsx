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

/** Must match POSSIBLE_DUPLICATE in the API's duplicate.util.ts. */
const POSSIBLE_DUPLICATE = 'POSSIBLE_DUPLICATE';

/**
 * The API asks before it records something that looks entered twice. `watch` holds the form values: when one
 * changes, the warning and its tick are cleared, so a tick never covers something the person has not seen.
 */
export function useDuplicateCheck(watch: ReadonlyArray<unknown>) {
  const [warning, setWarning] = React.useState<string | null>(null);
  const [confirmed, setConfirmed] = React.useState(false);
  React.useEffect(() => {
    setWarning(null);
    setConfirmed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(watch)]);
  return {
    warning,
    confirmed,
    setConfirmed,
    /** Nothing can be sent until the box is ticked. */
    blocked: warning !== null && !confirmed,
    /** True when the failure was the duplicate question, which is then shown instead of an error. */
    caught(result: { error: string; code?: string }) {
      if (result.code !== POSSIBLE_DUPLICATE) return false;
      setWarning(result.error);
      setConfirmed(false);
      return true;
    },
  };
}

export function DuplicateWarning({ check, confirm }: { check: ReturnType<typeof useDuplicateCheck>; confirm: string }) {
  if (!check.warning) return null;
  return (
    <div role="alert" className="space-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p>{check.warning}</p>
      <label className="flex items-start gap-2 font-medium">
        <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-amber-400" checked={check.confirmed} onChange={(e) => check.setConfirmed(e.target.checked)} />
        {confirm}
      </label>
    </div>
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
