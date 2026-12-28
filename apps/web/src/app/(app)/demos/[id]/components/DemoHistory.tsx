"use client";

import * as React from 'react';

import { Timeline } from '@/components/ui/Timeline';
import { demoHistory } from '@/lib/demo/demo-history';
import { fmtIstDateTime } from '@/lib/time';

/** How many of the newest steps show before "Show all". */
const SHOWN = 5;

/** What happened to a demo, newest first: the step, who did it and when. */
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
            <div key={l.id} className="mb-4 ml-5 last:mb-0">
              <span aria-hidden className="absolute -left-1 mt-1.5 h-2 w-2 rounded-full bg-blue-500 ring-4 ring-white" />
              <p className="text-sm font-medium text-slate-900">{l.title}</p>
              {l.by && <p className="break-words text-xs text-slate-700">By {l.by}</p>}
              <time dateTime={l.at} title={fmtIstDateTime(l.at)} className="block text-xs text-slate-600">{fmtIstDateTime(l.at, false)}</time>
              {l.note && <p className="mt-0.5 break-words text-xs text-slate-600">Reason: {l.note}</p>}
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
