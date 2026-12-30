'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { setExchangeRateAction } from '../actions';
import { businessTodayIso } from '@/lib/time';

const field = 'h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

/** Enter the rate for a day. Used only for reports in one currency and cross-currency transfers. */
export function ExchangeRateForm() {
  const router = useRouter();
  const [fromCurrency, setFrom] = React.useState<'AED' | 'INR'>('AED');
  const [rate, setRate] = React.useState('');
  const [rateDate, setDate] = React.useState(() => businessTodayIso());
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [busy, startTransition] = React.useTransition();
  const toCurrency = fromCurrency === 'AED' ? 'INR' : 'AED';
  const valid = /^\d{1,10}(\.\d{1,8})?$/.test(rate) && Number(rate) > 0 && !!rateDate;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        setError(null);
        setSaved(null);
        startTransition(async () => {
          const result = await setExchangeRateAction({ fromCurrency, toCurrency, rate, rateDate });
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setSaved(`Saved: 1 ${fromCurrency} = ${rate} ${toCurrency} for ${rateDate}.`);
          setRate('');
          router.refresh();
        });
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
          From
          <select className={field} value={fromCurrency} onChange={(e) => setFrom(e.target.value as 'AED' | 'INR')}>
            <option value="AED">1 AED</option>
            <option value="INR">1 INR</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
          Rate in {toCurrency}
          <input
            className={`${field} w-36 tabular-nums`}
            inputMode="decimal"
            value={rate}
            onChange={(e) => setRate(e.target.value.trim())}
            placeholder={fromCurrency === 'AED' ? 'e.g. 22.65' : 'e.g. 0.0441'}
            aria-invalid={rate !== '' && !valid}
            aria-describedby="rate-help"
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
          For the date
          <input type="date" className={field} value={rateDate} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <button type="submit" disabled={!valid || busy} className="h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
          {busy ? 'Saving…' : 'Save rate'}
        </button>
      </div>
      <p id="rate-help" className="text-xs text-slate-500">
        A rate is never overwritten. Saving again for the same date keeps the old one in the history and uses the new one.
      </p>
      {!valid && !busy && <p className="text-xs text-slate-600">Enter a rate and a date to save.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {saved && <p role="status" className="text-sm text-brand-700">{saved}</p>}
    </form>
  );
}
