'use client';

import * as React from 'react';

import { Button } from '@/components/ui/Button';
import { TimeInput12 } from '@/components/ui/TimeInput12';
import { cn } from '@/lib/utils';

import { saveWorkingHoursAction, type WorkingHours } from './actions';

const DAYS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
];

export function WorkingHoursForm({ initial }: { initial: WorkingHours }) {
  const [hours, setHours] = React.useState(initial);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  const change = (part: Partial<WorkingHours>) => {
    setHours((h) => ({ ...h, ...part }));
    setSaved(false);
    setError(null);
  };
  const toggle = (day: number) =>
    change({ workingDays: hours.workingDays.includes(day) ? hours.workingDays.filter((d) => d !== day) : [...hours.workingDays, day] });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hours.workingDays.length === 0) return setError('Choose at least one working day.');
    // Both are "HH:MM" on a 24-hour clock, so they compare as text.
    if (hours.endTime <= hours.startTime) return setError('The end time must be after the start time.');
    setSaving(true);
    try {
      const res = await saveWorkingHoursAction(hours);
      if (res.ok) {
        setHours(res.data);
        setSaved(true);
      } else setError(res.message);
    } catch {
      setError('Could not save the working hours. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-6 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-slate-700">Start (India time)</p>
          <TimeInput12 aria-label="Start time, India" value={hours.startTime} onChange={(e) => change({ startTime: e.target.value })} required />
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-slate-700">End (India time)</p>
          <TimeInput12 aria-label="End time, India" value={hours.endTime} onChange={(e) => change({ endTime: e.target.value })} required />
        </div>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-slate-700">Working days</legend>
        <div className="flex flex-wrap gap-2">
          {DAYS.map((day) => {
            const on = hours.workingDays.includes(day.value);
            return (
              <button
                key={day.value}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(day.value)}
                className={cn(
                  'h-11 min-w-[56px] rounded-md border px-3 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                  on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                )}
              >
                {day.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <p className="text-sm text-slate-600">Used for Delayed Contact on the dashboard.</p>

      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <div className="flex items-center gap-3">
        <Button type="submit" isLoading={saving}>Save</Button>
        {saved && <p role="status" className="text-sm font-medium text-emerald-700">Saved</p>}
      </div>
    </form>
  );
}
