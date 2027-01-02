import Link from 'next/link';
import { ChevronDown } from 'lucide-react';

import { Stars } from '@/components/ui/StarRating';
import { demoResult, type StudentDemoView } from '@/lib/demo/student-demo-view';
import { fmtIstDateTime } from '@/lib/time';

/** A student's demos, newest first. Each row says what it was and how it ended; the report opens on a click. */
export function StudentDemoList({ demos }: { demos: readonly StudentDemoView[] }) {
  return (
    <ul role="list" className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm" data-testid="student-demos">
      {demos.map((d) => {
        const result = demoResult(d.status);
        const people = [d.tutor && `Tutor: ${d.tutor}`, d.coordinator && `Coordinator: ${d.coordinator}`].filter(Boolean).join(' · ');
        return (
          <li key={d.id} className="space-y-1 p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="break-words font-semibold text-slate-900">{d.subjects.join(', ') || 'Demo'}</span>
              <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${result.className}`}>{result.label}</span>
              {d.rating ? <Stars value={d.rating} /> : null}
              {d.canOpen && (
                <Link href={`/demos/${d.id}`} aria-label={`Open demo ${d.businessId}`} className="ml-auto rounded font-medium text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  Open
                </Link>
              )}
            </div>
            <p className="text-slate-600">{fmtIstDateTime(d.at)} · {d.businessId}</p>
            {people && <p className="break-words text-slate-600">{people}</p>}
            {d.cancelReason && <p className="break-words text-slate-600">Reason: {d.cancelReason}</p>}
            {d.report.length > 0 && (
              <details className="group">
                <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1 rounded font-medium text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  Demo report
                  <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <dl className="grid gap-3 rounded-md bg-slate-50 p-3 sm:grid-cols-2">
                  {d.report.map((line) => (
                    <div key={line.label} className="min-w-0">
                      <dt className="text-xs font-medium text-slate-600">{line.label}</dt>
                      <dd className="whitespace-pre-line break-words text-slate-900">{line.text}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
