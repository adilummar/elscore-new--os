import * as React from 'react';

import { HoursPeriod, PERIOD_OPTIONS, toMonthly } from '@/lib/agreed-hours';

const FIELD = 'h-10 rounded-md border border-slate-300 bg-white text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500';

/** The hours a parent agreed to, with how often they repeat. Says what that comes to in a month, since that is what is priced. */
export function AgreedHoursInput({ id, hours, period, onHours, onPeriod, subject, disabled, required }: {
  id: string;
  hours: string;
  period: HoursPeriod;
  onHours: (hours: string) => void;
  onPeriod: (period: HoursPeriod) => void;
  /** Names the subject for screen readers where several inputs are on one page. */
  subject?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const n = Number(hours);
  const monthly = hours !== '' && n > 0 ? toMonthly(n, period) : null;
  return (
    <div>
      <div className="flex items-center gap-2">
        <input id={id} type="number" inputMode="decimal" min="0.5" step="any" required={required} disabled={disabled} aria-label={`Agreed hours${subject ? ` for ${subject}` : ''}`} aria-describedby={`${id}-month`}
          className={`${FIELD} w-20 px-2 font-semibold`} value={hours} placeholder="e.g. 4" onChange={(e) => onHours(e.target.value)} />
        <select disabled={disabled} aria-label={`How often the hours repeat${subject ? ` for ${subject}` : ''}`} className={`${FIELD} px-2`} value={period} onChange={(e) => onPeriod(e.target.value as HoursPeriod)}>
          {PERIOD_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <p id={`${id}-month`} className="mt-1 text-xs text-slate-600">{monthly !== null && period !== 'MONTHLY' ? `${monthly} hours a month of four weeks` : ''}</p>
    </div>
  );
}
