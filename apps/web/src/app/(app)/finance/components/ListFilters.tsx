'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { RotateCcw, Search } from 'lucide-react';

import { PERIODS } from '@/lib/finance/period';

const fieldClass = 'h-10 rounded-md border border-slate-300 bg-surface px-3 text-sm text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

export interface FilterSelect {
  /** The address parameter this select sets. */
  name: string;
  label: string;
  /** The first, empty choice, e.g. "All products". */
  allLabel: string;
  options: Array<{ value: string; label: string }>;
}

/**
 * Filter bar for Finance lists. Every choice lives in the address, so Back, refresh and a shared link
 * show the same list. Selects apply at once; search applies on Enter; a custom range applies with its button.
 * Changing a filter always goes back to the first page.
 */
export function ListFilters({
  label,
  searchLabel,
  searchPlaceholder,
  dateLabel,
  selects,
  periods = PERIODS,
  anyDateLabel = 'Any date',
}: {
  label: string;
  /** Leave out for lists with no text search. */
  searchLabel?: string;
  searchPlaceholder?: string;
  /** Leave out for lists with no date to filter by. */
  dateLabel?: string;
  selects: FilterSelect[];
  /** Date choices; defaults to the Finance periods. Include { value: 'custom' } to offer a range. */
  periods?: ReadonlyArray<{ value: string; label: string }>;
  anyDateLabel?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = React.useTransition();
  const period = params.get('period') ?? '';
  const [search, setSearch] = React.useState(params.get('search') ?? '');
  const [customFrom, setCustomFrom] = React.useState(params.get('from') ?? '');
  const [customTo, setCustomTo] = React.useState(params.get('to') ?? '');

  // Keep the box in step when Back/Forward changes the address.
  React.useEffect(() => setSearch(params.get('search') ?? ''), [params]);

  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    // Back to the first page, whichever way the list pages.
    next.delete('cursor');
    next.delete('page');
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    startTransition(() => router.push(`${pathname}${next.toString() ? `?${next.toString()}` : ''}`, { scroll: false }));
  };

  const names = [...(searchLabel ? ['search'] : []), ...(dateLabel ? ['period'] : []), ...selects.map((s) => s.name)];
  const active = names.filter((k) => params.get(k)).length;
  const customReady = !!customFrom && !!customTo && customFrom <= customTo;

  return (
    <form
      className="space-y-3"
      aria-label={label}
      aria-busy={pending}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        go({ search: search.trim() || null });
      }}
    >
      {searchLabel && (
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs font-medium text-slate-500 sm:max-w-sm">
          {searchLabel}
          <span className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input type="search" className={`${fieldClass} w-full pl-9`} placeholder={searchPlaceholder} value={search} onChange={(e) => setSearch(e.target.value)} />
          </span>
        </label>
        <button type="submit" className="h-10 rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
          Search
        </button>
      </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        {dateLabel && (
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
          {dateLabel}
          <select
            className={fieldClass}
            value={period}
            onChange={(e) => {
              const v = e.target.value;
              // Custom shows the date boxes; the list narrows once both dates are applied.
              if (v === 'custom') go({ period: 'custom', from: customReady ? customFrom : null, to: customReady ? customTo : null });
              else go({ period: v || null, from: null, to: null });
            }}
          >
            <option value="">{anyDateLabel}</option>
            {periods.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </label>
        )}

        {dateLabel && period === 'custom' && (
          <>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              From
              <input type="date" className={fieldClass} value={customFrom} max={customTo || undefined} onChange={(e) => setCustomFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              To
              <input type="date" className={fieldClass} value={customTo} min={customFrom || undefined} onChange={(e) => setCustomTo(e.target.value)} />
            </label>
            <button
              type="button"
              onClick={() => go({ period: 'custom', from: customFrom, to: customTo })}
              disabled={!customReady}
              className="h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              Apply dates
            </button>
            {(!customFrom || !customTo || customFrom > customTo) && <span className="self-center text-xs text-slate-600">{customFrom && customTo ? 'The end date is before the start date.' : 'Choose both dates.'}</span>}
          </>
        )}

        {selects.map((s) => (
          <label key={s.name} className="flex flex-col gap-1 text-xs font-medium text-slate-500">
            {s.label}
            <select className={`${fieldClass} max-w-[220px]`} value={params.get(s.name) ?? ''} onChange={(e) => go({ [s.name]: e.target.value || null })}>
              <option value="">{s.allLabel}</option>
              {s.options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
        ))}

        {active > 0 && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              go(Object.fromEntries([...names, 'from', 'to'].map((k) => [k, null])));
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Clear {active === 1 ? 'filter' : `${active} filters`}
          </button>
        )}
        {pending && <span className="h-10 self-end py-2.5 text-xs text-slate-500" role="status">Updating…</span>}
      </div>
    </form>
  );
}
