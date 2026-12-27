"use client";

import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { longDayLabel } from '../mentoring/timetable-view';
import { shiftMonth } from './earnings-view';

/** One month at a time. `month` is its first date; nothing after `last` can be chosen. */
export function MonthPicker({ month, last, onChange }: { month: string; last?: string; onChange: (month: string) => void }) {
  return (
    <div role="group" aria-label="Month" className="flex items-center gap-1 sm:ml-auto">
      <Button type="button" variant="outline" className="h-11 w-11 p-0" aria-label="Previous month" onClick={() => onChange(shiftMonth(month, -1))}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
      <span className="w-36 text-center text-sm font-semibold text-slate-900" aria-live="polite">{longDayLabel(month).replace(/^\w+, 1 /, '')}</span>
      <Button type="button" variant="outline" className="h-11 w-11 p-0" aria-label="Next month" disabled={!!last && month >= last} onClick={() => onChange(shiftMonth(month, 1))}><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
    </div>
  );
}
