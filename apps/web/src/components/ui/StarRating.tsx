"use client";

import * as React from 'react';
import { Star } from 'lucide-react';

import { cn } from '@/lib/utils';

const WORDS = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
const FULL = 'fill-amber-400 text-amber-400';
const EMPTY = 'fill-transparent text-slate-400';

/**
 * One row of five stars, as in Google reviews: point at a star to preview it, press it to choose. They are radio buttons
 * underneath, so the arrow keys work, and the choice is also written in words.
 */
export function StarRating({ value, onChange, label, id }: { value: number; onChange: (stars: number) => void; label: string; id?: string }) {
  const [over, setOver] = React.useState(0);
  const name = React.useId();
  const shown = over || value;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div id={id} role="radiogroup" aria-label={label} className="-ml-1.5 flex" onPointerLeave={() => setOver(0)}>
        {WORDS.map((word, i) => {
          const n = i + 1;
          return (
            <label
              key={n}
              title={word}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setOver(n)}
              className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full focus-within:ring-2 focus-within:ring-brand-500"
            >
              <input type="radio" name={name} value={n} checked={value === n} onChange={() => onChange(n)} aria-label={`${n} ${n === 1 ? 'star' : 'stars'}, ${word}`} className="sr-only" />
              <Star aria-hidden="true" strokeWidth={1.5} className={cn('h-8 w-8 transition-colors motion-reduce:transition-none', n <= shown ? FULL : EMPTY)} />
            </label>
          );
        })}
      </div>
      <span className="text-sm text-slate-700" aria-hidden="true">{shown ? WORDS[shown - 1] : 'Tap a star to rate'}</span>
    </div>
  );
}

/** A saved rating, read only: the number and five small stars. */
export function Stars({ value }: { value: number }) {
  return (
    <span role="img" aria-label={`${value} out of 5 stars`} className="inline-flex items-center gap-1 align-middle">
      <span aria-hidden="true">{value}</span>
      <span aria-hidden="true" className="inline-flex">
        {WORDS.map((w, i) => <Star key={w} strokeWidth={1.5} className={cn('h-4 w-4', i < Math.round(value) ? FULL : EMPTY)} />)}
      </span>
    </span>
  );
}
