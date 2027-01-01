'use client';

import type { FamilyDemo } from '@/lib/demo/parent-reply';
import { fmtIstDateTime } from '@/lib/time';

/** Tick boxes for the other open demos of the same family. */
export function FamilyDemoTicks({ title, demos, ticked, blocked, disabled, onChange }: {
  title: string;
  demos: FamilyDemo[];
  ticked: string[];
  /** Why a demo cannot be ticked now. */
  blocked?: (demo: FamilyDemo) => string | undefined;
  disabled?: boolean;
  onChange: (ids: string[]) => void;
}) {
  if (demos.length === 0) return null;
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium text-slate-800">{title}</legend>
      {demos.map((demo) => {
        const why = blocked?.(demo);
        const on = !why && ticked.includes(demo.id);
        return (
          <label key={demo.id} className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-sm ${why ? 'border-slate-200 bg-slate-50 text-slate-500' : on ? 'cursor-pointer border-brand-600 bg-brand-50 text-slate-900' : 'cursor-pointer border-slate-200 text-slate-800 hover:bg-slate-50'}`}>
            <input type="checkbox" checked={on} disabled={Boolean(why)} onChange={() => onChange(on ? ticked.filter((id) => id !== demo.id) : [...ticked, demo.id])} className="h-4 w-4 shrink-0 accent-brand-600" />
            <span>
              <span className="font-medium">{demo.studentName}, {demo.subject}</span>
              <span className="block text-xs text-slate-600">{fmtIstDateTime(demo.scheduledAt)}{why && ` (${why})`}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
