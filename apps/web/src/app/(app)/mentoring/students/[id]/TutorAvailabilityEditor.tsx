"use client";

import * as React from 'react';
import { Button } from '@/components/ui/Button';
import { WeeklyHoursPicker } from '@/components/availability/WeeklyHoursPicker';
import {
  AvailabilityWindow,
  DAY_NAMES,
  DayNumber,
  clockToMinutes,
  formatRange,
  minutesToClock,
  validateAvailability,
} from '../../tutor-availability';

/** A time a class needs, offered as a one-click addition to the tutor's working hours. */
export interface NeededTime {
  dayNumber: DayNumber;
  startMinute: number;
  endMinute: number;
}

interface Props {
  /** Who the hours belong to, for the heading and the field labels. */
  name: string;
  initial: AvailabilityWindow[];
  onSave: (windows: AvailabilityWindow[]) => Promise<void>;
  onCancel?: () => void;
  needed?: NeededTime[];
  saveLabel?: string;
}

const same = (a: AvailabilityWindow[], b: AvailabilityWindow[]) => JSON.stringify(a) === JSON.stringify(b);

/** Adds a range, joining it to any range on that day that it overlaps or touches, so the result is always valid. */
export function addRange(windows: AvailabilityWindow[], add: AvailabilityWindow): AvailabilityWindow[] {
  let start = clockToMinutes(add.start);
  let end = clockToMinutes(add.end);
  const keep: AvailabilityWindow[] = [];
  for (const w of windows) {
    const ws = clockToMinutes(w.start);
    const we = clockToMinutes(w.end);
    if (w.day === add.day && ws <= end && we >= start) {
      start = Math.min(start, ws);
      end = Math.max(end, we);
    } else keep.push(w);
  }
  return [...keep, { day: add.day, start: minutesToClock(start), end: minutesToClock(end) }];
}

/**
 * A tutor's weekly working hours: several time ranges a day, a day with none is a day off, and two ranges on one day
 * leave a break. The same rules run here and on the server; the server is the authority.
 */
export function TutorAvailabilityEditor({ name, initial, onSave, onCancel, needed = [], saveLabel = 'Save availability' }: Props) {
  const [windows, setWindows] = React.useState<AvailabilityWindow[]>(initial);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const checked = validateAvailability(windows);
  const start = validateAvailability(initial);
  const dirty = !same(start.ok ? start.value : initial, checked.ok ? checked.value : windows);


  const save = async () => {
    if (!checked.ok) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(checked.value);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The availability could not be saved. Please try again.');
    }
    setSaving(false);
  };

  return (
    <div className="space-y-3" data-testid="tutor-availability-editor">
      <p className="text-sm text-slate-600">
        Working hours for <span className="font-medium text-slate-900">{name}</span>. Pick the usual hours, apply them to the days, then tap a day to change only that day.
        A day with no hours is a day off; two blocks on one day leave a break. Changing the hours never changes a class that is already booked.
      </p>

      {needed.length > 0 && (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <p className="font-medium">Times this student needs</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {needed.map((n) => (
              <button
                key={`${n.dayNumber}-${n.startMinute}`}
                type="button"
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-100"
                onClick={() => setWindows((current) => addRange(current, { day: n.dayNumber, start: minutesToClock(n.startMinute), end: minutesToClock(n.endMinute) }))}
              >
                Add {DAY_NAMES[n.dayNumber]} {formatRange(n.startMinute, n.endMinute)}
              </button>
            ))}
          </div>
        </div>
      )}

      <WeeklyHoursPicker value={windows} onChange={setWindows} />

      {!checked.ok && <p role="alert" className="text-xs font-medium text-red-600">{checked.message}</p>}
      {error && <p role="alert" className="text-xs font-medium text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" isLoading={saving} disabled={!checked.ok || !dirty} onClick={save}>{saveLabel}</Button>
        {onCancel && <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button>}
        {!dirty && checked.ok && <span className="text-xs text-slate-500">No changes yet</span>}
      </div>
    </div>
  );
}
