"use client";

import * as React from 'react';
import { Check, ChevronDown, ChevronUp, Copy, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { AvailabilityWindow, DAY_NAMES, DAY_ORDER, DayNumber, MinuteWindow, clockToMinutes, minutesToClock } from '@/app/(app)/mentoring/tutor-availability';
import {
  END_OF_DAY,
  HOURS,
  addInterval,
  dayRanges,
  formatInterval,
  formatMinute,
  formatRanges,
  hourState,
  removeInterval,
  sameRanges,
  setDayRanges,
  setDaysRanges,
} from './weekly-hours';

const SHORT: Record<DayNumber, string> = { 0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat' };
const WEEKDAYS: DayNumber[] = [1, 2, 3, 4, 5];
const WEEKEND: DayNumber[] = [6, 0];

interface HourGridProps {
  ranges: MinuteWindow[];
  onChange: (next: MinuteWindow[]) => void;
  /** Names the grid for screen readers, e.g. "Usual hours" or "Wednesday". */
  label: string;
}

/**
 * All 24 hours of a day as two rows, AM and PM. Tap an hour to switch it on or off, or drag across several. Every change
 * builds on the latest ranges, so minutes set elsewhere (e.g. 7:30) are kept unless that hour is switched.
 */
function HourGrid({ ranges, onChange, label }: HourGridProps) {
  const drag = React.useRef<{ mode: 'add' | 'remove'; seen: Set<number> } | null>(null);
  const latest = React.useRef(ranges);
  latest.current = ranges;

  const apply = (hour: number, mode: 'add' | 'remove') => {
    const s = hour * 60;
    const next = mode === 'add' ? addInterval(latest.current, s, s + 60) : removeInterval(latest.current, s, s + 60);
    latest.current = next;
    onChange(next);
  };

  React.useEffect(() => {
    const stop = () => (drag.current = null);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, []);

  const hourAt = (x: number, y: number) => {
    const el = typeof document !== 'undefined' ? (document.elementFromPoint(x, y) as HTMLElement | null) : null;
    const cell = el?.closest<HTMLElement>('[data-hour]');
    return cell && cell.closest('[data-grid]') ? Number(cell.dataset.hour) : null;
  };

  const row = (half: 'AM' | 'PM') => (
    <div className="flex items-center gap-1">
      <span className="w-8 shrink-0 text-[11px] font-semibold uppercase text-slate-500">{half}</span>
      <div className="grid flex-1 grid-cols-12 gap-1">
        {HOURS.slice(half === 'AM' ? 0 : 12, half === 'AM' ? 12 : 24).map((hour) => {
          const state = hourState(ranges, hour);
          const shown = hour % 12 === 0 ? 12 : hour % 12;
          return (
            <button
              key={hour}
              type="button"
              data-hour={hour}
              aria-pressed={state === 'full'}
              aria-label={`${label}: ${formatMinute(hour * 60)} to ${formatMinute(hour * 60 + 60)}`}
              title={`${formatMinute(hour * 60)} to ${formatMinute(hour * 60 + 60)}`}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                const mode = state === 'full' ? 'remove' : 'add';
                drag.current = { mode, seen: new Set([hour]) };
                apply(hour, mode);
              }}
              // Keyboard (Enter/Space) only: a pointer already acted on pointer down.
              onClick={(e) => e.detail === 0 && apply(hour, state === 'full' ? 'remove' : 'add')}
              className={[
                'h-9 select-none rounded-md border text-xs font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                state === 'full' && 'border-brand-600 bg-brand-600 text-white hover:bg-brand-700',
                state === 'partial' && 'border-brand-300 bg-brand-100 text-brand-800 hover:bg-brand-200',
                state === 'none' && 'border-slate-200 bg-white text-slate-600 hover:border-brand-300 hover:bg-brand-50',
              ].filter(Boolean).join(' ')}
            >
              {shown}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      data-grid
      role="group"
      aria-label={`${label}, 24 hours`}
      className="space-y-1"
      style={{ touchAction: 'pan-y' }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const hour = hourAt(e.clientX, e.clientY);
        if (hour == null || d.seen.has(hour)) return;
        d.seen.add(hour);
        apply(hour, d.mode);
      }}
    >
      {row('AM')}
      {row('PM')}
    </div>
  );
}

/** The chosen ranges as removable chips. */
function RangeChips({ ranges, onRemove, empty }: { ranges: MinuteWindow[]; onRemove: (r: MinuteWindow) => void; empty: string }) {
  if (!ranges.length) return <p className="text-xs text-slate-500">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5" role="list">
      {ranges.map((r) => (
        <li key={`${r.start}-${r.end}`} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-2.5 pr-1 text-xs font-medium text-brand-800 ring-1 ring-inset ring-brand-200">
          {formatInterval(r)}
          <button type="button" aria-label={`Remove ${formatInterval(r)}`} className="rounded-full p-0.5 hover:bg-brand-100" onClick={() => onRemove(r)}>
            <X aria-hidden className="h-3 w-3" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A day's hours as a thin 24-hour bar. */
function DayBar({ ranges }: { ranges: MinuteWindow[] }) {
  return (
    <div className="relative h-3 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
      {[6, 12, 18].map((h) => <span key={h} className="absolute inset-y-0 w-px bg-slate-300" style={{ left: `${(h / 24) * 100}%` }} />)}
      {ranges.map((r) => (
        <span key={`${r.start}-${r.end}`} className="absolute inset-y-0 rounded-full bg-brand-500" style={{ left: `${(r.start / END_OF_DAY) * 100}%`, width: `${((r.end - r.start) / END_OF_DAY) * 100}%` }} />
      ))}
    </div>
  );
}

const clockOf = (m: number) => (m >= END_OF_DAY ? '23:59' : minutesToClock(m));
const minuteOf = (clock: string) => (clock === '23:59' ? END_OF_DAY : clockToMinutes(clock));

/** Exact start and end times for one day, for minutes the hour grid cannot show (e.g. 7:30). */
function ExactTimes({ day, ranges, onChange }: { day: DayNumber; ranges: MinuteWindow[]; onChange: (next: MinuteWindow[]) => void }) {
  // Edited as typed; joined and sorted only when it is valid, so a half-typed time is not thrown away.
  const [rows, setRows] = React.useState(() => ranges.map((r) => ({ start: clockOf(r.start), end: clockOf(r.end) })));
  React.useEffect(() => setRows(ranges.map((r) => ({ start: clockOf(r.start), end: clockOf(r.end) }))), [JSON.stringify(ranges)]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next: { start: string; end: string }[]) => {
    setRows(next);
    if (next.every((r) => /^\d\d:\d\d$/.test(r.start) && /^\d\d:\d\d$/.test(r.end) && minuteOf(r.end) > clockToMinutes(r.start))) {
      onChange(next.map((r) => ({ start: clockToMinutes(r.start), end: minuteOf(r.end) })));
    }
  };

  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <span className="inline-block"><Input aria-label={`${DAY_NAMES[day]} range ${i + 1} start`} type="time" className="h-9" value={r.start} onChange={(e) => commit(rows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} /></span>
          <span className="text-xs text-slate-500">to</span>
          <span className="inline-block"><Input aria-label={`${DAY_NAMES[day]} range ${i + 1} end`} type="time" className="h-9" value={r.end} onChange={(e) => commit(rows.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} /></span>
          {r.end === '23:59' && <span className="text-xs text-slate-500">(midnight)</span>}
        </div>
      ))}
      {!rows.length && <p className="text-xs text-slate-500">No hours on this day. Pick hours above first.</p>}
    </div>
  );
}

interface Props {
  value: AvailabilityWindow[];
  onChange: (next: AvailabilityWindow[]) => void;
  /** Opens one day's editor at first, e.g. in tests. */
  initialOpenDay?: DayNumber | null;
}

/**
 * Weekly hours in three steps: pick the usual hours on a 24-hour grid (several blocks, e.g. morning and evening), apply
 * them to all days or chosen days, then tap any day to change only that day.
 */
export function WeeklyHoursPicker({ value, onChange, initialOpenDay = null }: Props) {
  const [template, setTemplate] = React.useState<MinuteWindow[]>([]);
  const [days, setDays] = React.useState<DayNumber[]>([...DAY_ORDER]);
  const [openDay, setOpenDay] = React.useState<DayNumber | null>(initialOpenDay);
  const [exact, setExact] = React.useState(false);
  const [applied, setApplied] = React.useState<string | null>(null);

  // Every change builds on the latest hours, so quick taps never overwrite each other.
  const latest = React.useRef(value);
  latest.current = value;
  const change = (next: AvailabilityWindow[]) => {
    latest.current = next;
    onChange(next);
  };

  const toggleDay = (d: DayNumber) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : DAY_ORDER.filter((x) => x === d || cur.includes(x))));
  const isSet = (set: DayNumber[]) => set.length === days.length && set.every((d) => days.includes(d));
  const daysLabel = isSet([...DAY_ORDER]) ? 'all days' : isSet(WEEKDAYS) ? 'Monday to Friday' : isSet(WEEKEND) ? 'the weekend' : days.map((d) => SHORT[d]).join(', ');

  const applyTemplate = () => {
    change(setDaysRanges(latest.current, days, template));
    setApplied(`${formatRanges(template)} set for ${daysLabel}.`);
  };

  const preset = (start: number, end: number) => setTemplate((cur) => addInterval(cur, start, end));

  return (
    <div className="space-y-4" data-testid="weekly-hours-picker">
      {/* Step 1 and 2: the usual hours, applied to many days at once. */}
      <section className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:p-4" aria-labelledby="wh-quick">
        <div>
          <h3 id="wh-quick" className="text-sm font-semibold text-slate-900">1. Pick the usual hours</h3>
          <p className="text-xs text-slate-500">Tap an hour, or drag across several. Pick as many blocks as you need, for example 7 to 10 AM and 7 to 9 PM.</p>
        </div>
        <HourGrid label="Usual hours" ranges={template} onChange={(r) => (setTemplate(r), setApplied(null))} />
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-500">Quick add:</span>
          <button type="button" className="rounded-md border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100" onClick={() => preset(7 * 60, 10 * 60)}>Morning 7 to 10 AM</button>
          <button type="button" className="rounded-md border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100" onClick={() => preset(19 * 60, 21 * 60)}>Evening 7 to 9 PM</button>
          <button type="button" className="rounded-md border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100" onClick={() => setTemplate([{ start: 0, end: END_OF_DAY }])}>All 24 hours</button>
          {template.length > 0 && <button type="button" className="rounded-md px-2 py-1 text-slate-600 hover:bg-slate-100" onClick={() => setTemplate([])}>Clear</button>}
        </div>
        <RangeChips ranges={template} empty="No hours picked yet." onRemove={(r) => setTemplate((cur) => removeInterval(cur, r.start, r.end))} />

        <div className="space-y-2 border-t border-slate-200 pt-3">
          <h3 className="text-sm font-semibold text-slate-900">2. Choose the days</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {DAY_ORDER.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days.includes(d)}
                onClick={() => toggleDay(d)}
                className={`h-8 w-11 rounded-md border text-xs font-medium ${days.includes(d) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'}`}
              >
                {SHORT[d]}
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-slate-300" aria-hidden />
            <button type="button" className="rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50" onClick={() => setDays([...DAY_ORDER])}>All days</button>
            <button type="button" className="rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50" onClick={() => setDays(WEEKDAYS)}>Mon to Fri</button>
            <button type="button" className="rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50" onClick={() => setDays(WEEKEND)}>Weekend</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={!days.length || !template.length} onClick={applyTemplate}>
              Apply to {daysLabel}
            </Button>
            {!!template.length && !days.length && !applied && <span className="text-xs text-slate-600">Choose the days first.</span>}
            {!template.length && !applied && <span className="text-xs text-slate-500">Pick hours above first.</span>}
            {applied && <span role="status" className="inline-flex items-center gap-1 text-xs text-emerald-700"><Check aria-hidden className="h-3.5 w-3.5" />{applied} Tap a day below to change only that day.</span>}
          </div>
          {template.length > 0 && days.some((d) => dayRanges(value, d).length > 0) && !applied && (
            <p className="text-xs text-amber-700">This replaces the hours already set on the chosen days.</p>
          )}
        </div>
      </section>

      {/* Step 3: the week, one day at a time. */}
      <section className="space-y-2" aria-labelledby="wh-week">
        <div className="flex items-end justify-between gap-2">
          <h3 id="wh-week" className="text-sm font-semibold text-slate-900">3. The week <span className="font-normal text-slate-500">(tap a day to change only that day)</span></h3>
        </div>
        <ul role="list" className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {DAY_ORDER.map((day) => {
            const ranges = dayRanges(value, day);
            const open = openDay === day;
            return (
              <li key={day} data-day={day} className={open ? 'bg-brand-50/40' : undefined}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => (setOpenDay(open ? null : day), setExact(false))}
                  className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left hover:bg-slate-50 sm:flex-nowrap"
                >
                  <span className="w-24 shrink-0 text-sm font-medium text-slate-800">{DAY_NAMES[day]}</span>
                  <span className="order-last w-full sm:order-none sm:flex-1"><DayBar ranges={ranges} /></span>
                  <span className={`min-w-0 flex-1 truncate text-xs sm:w-56 sm:flex-none ${ranges.length ? 'text-slate-700' : 'text-slate-400'}`}>{ranges.length ? formatRanges(ranges) : 'Not working'}</span>
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-brand-700">
                    {open ? <>Close<ChevronUp aria-hidden className="h-3.5 w-3.5" /></> : <>Edit<ChevronDown aria-hidden className="h-3.5 w-3.5" /></>}
                  </span>
                </button>
                {open && (
                  <div className="space-y-3 border-t border-slate-200 px-3 py-3">
                    <HourGrid label={DAY_NAMES[day]} ranges={ranges} onChange={(r) => change(setDayRanges(latest.current, day, r))} />
                    <RangeChips ranges={ranges} empty="Not working on this day." onRemove={(r) => change(setDayRanges(latest.current, day, removeInterval(ranges, r.start, r.end)))} />
                    <button type="button" className="text-xs font-medium text-brand-700 hover:underline" aria-expanded={exact} onClick={() => setExact((x) => !x)}>
                      {exact ? 'Hide exact times' : 'Need minutes, like 7:30? Set exact times'}
                    </button>
                    {exact && <ExactTimes day={day} ranges={ranges} onChange={(r) => change(setDayRanges(latest.current, day, r))} />}
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                      <Button type="button" size="sm" variant="outline" disabled={!ranges.length} onClick={() => change(setDayRanges(latest.current, day, []))}>Day off</Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={DAY_ORDER.every((d) => sameRanges(dayRanges(value, d), ranges))}
                        onClick={() => change(setDaysRanges(latest.current, [...DAY_ORDER], ranges))}
                      >
                        <Copy aria-hidden className="mr-1 h-3.5 w-3.5" />Copy {SHORT[day]} to all days
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setOpenDay(null)}>Done</Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
