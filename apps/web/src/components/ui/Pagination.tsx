'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { lastPage, pageItems, pageRange } from '@/lib/pagination';
import { cn } from '@/lib/utils';

const BUTTON =
  'h-10 min-w-[40px] items-center justify-center rounded-md border px-2 text-sm font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:pointer-events-none disabled:opacity-40';
const PLAIN = 'border-transparent text-slate-700 hover:border-slate-300 hover:bg-slate-50';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
  /** What the list holds, in the plural: "leads". */
  noun: string;
  /** The top of the list, scrolled into view when the page changes. */
  topRef?: React.RefObject<HTMLElement>;
  disabled?: boolean;
  className?: string;
}

/** "21–40 of 87 leads" with the numbered pages beside it. */
export function Pagination({ page, pageSize, total, onChange, noun, topRef, disabled, className }: PaginationProps) {
  if (total <= 0) return null;
  const last = lastPage(total, pageSize);
  const { from, to } = pageRange(page, pageSize, total);
  const go = (next: number) => {
    onChange(next);
    topRef?.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <div className={cn('flex flex-col items-center justify-between gap-3 sm:flex-row', className)}>
      <p className="text-sm text-slate-600 tabular-nums" aria-live="polite">
        {from}–{to} of {total} {noun}
      </p>
      {last > 1 && (
        <nav aria-label={`Pages of ${noun}`} className="flex items-center gap-0.5 sm:gap-1">
          <button type="button" aria-label="Previous page" disabled={disabled || page <= 1} onClick={() => go(page - 1)} className={cn('inline-flex', BUTTON, PLAIN)}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          {pageItems(page, last).map((item, i) =>
            item === 'gap' ? (
              <span key={`gap-${i}`} aria-hidden="true" className="w-6 text-center text-sm text-slate-500">…</span>
            ) : (
              <button
                key={item}
                type="button"
                aria-label={`Page ${item}`}
                aria-current={item === page ? 'page' : undefined}
                disabled={disabled}
                onClick={() => item !== page && go(item)}
                className={cn(
                  // In the middle of a long list a phone has room for the current page only.
                  last > 5 && page > 3 && page < last - 2 && Math.abs(item - page) === 1 ? 'hidden sm:inline-flex' : 'inline-flex',
                  BUTTON,
                  item === page ? 'border-brand-600 bg-brand-600 text-white' : PLAIN,
                )}
              >
                {item}
              </button>
            ),
          )}
          <button type="button" aria-label="Next page" disabled={disabled || page >= last} onClick={() => go(page + 1)} className={cn('inline-flex', BUTTON, PLAIN)}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      )}
    </div>
  );
}
