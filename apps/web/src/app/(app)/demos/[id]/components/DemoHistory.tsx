"use client";

import * as React from 'react';
import { ChevronDown } from 'lucide-react';

import { Timeline } from '@/components/ui/Timeline';
import { demoHistory } from '@/lib/demo/demo-history';
import { fmtIstDateTime } from '@/lib/time';

/** How many of the newest steps show before "Show all". */
const SHOWN = 5;

/** What happened to a demo, newest first. Only the step shows; who, when and why open on a click. */
export function DemoHistory({ demo }: { demo: any }) {
  const [all, setAll] = React.useState(false);
  const lines = demoHistory(demo);
  const shown = all ? lines : lines.slice(0, SHOWN);
  return (
    <section aria-labelledby="demo-history">
      <h3 id="demo-history" className="mb-4 text-lg font-semibold text-slate-900">History</h3>
      {lines.length === 0 && <p className="text-sm text-slate-600">No history yet.</p>}
      {shown.length > 0 && (
        <Timeline>
          {shown.map((l) => (
            <div key={l.id} className="ml-5">
              <span aria-hidden className="absolute -left-1 mt-4 h-2 w-2 rounded-full bg-blue-500 ring-4 ring-white" />
              <details className="group">
                <summary className="-mx-2 flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded px-2 text-sm font-medium text-slate-900 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [&::-webkit-details-marker]:hidden">
                  {l.title}
                  <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="pb-3">
                  {l.by && <p className="break-words text-xs text-slate-700">By {l.by}</p>}
                  <time dateTime={l.at} title={fmtIstDateTime(l.at)} className="block text-xs text-slate-600">{fmtIstDateTime(l.at, false)}</time>
                  {l.note && <p className="mt-0.5 break-words text-xs text-slate-600">Reason: {l.note}</p>}
                </div>
              </details>
            </div>
          ))}
        </Timeline>
      )}
      {lines.length > SHOWN && (
        <button type="button" aria-expanded={all} onClick={() => setAll((x) => !x)} className="mt-3 rounded text-sm font-medium text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
          {all ? 'Show less' : `Show all ${lines.length}`}
        </button>
      )}
    </section>
  );
}
