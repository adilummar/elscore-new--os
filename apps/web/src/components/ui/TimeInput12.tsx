"use client";

import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * 12-hour time entry. The browser's own time box follows the computer's language settings and often shows a 24-hour
 * clock, so EL Score OS draws its own: hour (1-12), minute and AM/PM. The value stays what a time box gives, "HH:MM"
 * (24-hour, e.g. "17:30"), or "YYYY-MM-DDTHH:MM" for date and time, so code that reads it does not change. Changes are
 * reported like an input's change event (`e.target.value`), and a hidden input carries `name` for forms.
 */

type BaseProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  error?: string;
};

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const minuteOptions = (current: string | null) => {
  const list = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));
  if (current && !list.includes(current)) list.push(current);
  return list.sort();
};

/** "17:30" -> { hour: 5, minute: "30", pm: true }; anything else -> null. */
export function splitClock(value: string): { hour: number; minute: string; pm: boolean } | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!m) return null;
  const h = Number(m[1]) % 24;
  return { hour: h % 12 === 0 ? 12 : h % 12, minute: m[2], pm: h >= 12 };
}

/** { hour: 5, minute: "30", pm: true } -> "17:30". */
export function joinClock(hour: number, minute: string, pm: boolean): string {
  const h = (hour % 12) + (pm ? 12 : 0);
  return `${String(h).padStart(2, '0')}:${minute}`;
}

function fire(onChange: BaseProps['onChange'], value: string, name?: string, id?: string, type?: string) {
  if (!onChange) return;
  const target = { value, name: name ?? '', id: id ?? '', type: type ?? 'text' } as unknown as HTMLInputElement;
  onChange({ target, currentTarget: target } as React.ChangeEvent<HTMLInputElement>);
}

// min-w-max: a narrow width from the caller must never squeeze the hour, minute and AM/PM out of sight.
const SHELL =
  'flex h-10 w-full min-w-max items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900 focus-within:ring-2 focus-within:ring-brand-500 focus-within:border-brand-500 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700';
const SELECT = 'h-8 shrink-0 rounded bg-transparent px-1 text-sm focus:outline-none disabled:cursor-not-allowed';

function ClockSelects({
  clock, onPick, disabled, required, label, idBase,
}: { clock: string; onPick: (v: string) => void; disabled?: boolean; required?: boolean; label: string; idBase?: string }) {
  const parts = splitClock(clock);
  const pick = (patch: Partial<{ hour: number; minute: string; pm: boolean }>) => {
    const next = { hour: parts?.hour ?? 12, minute: parts?.minute ?? '00', pm: parts?.pm ?? false, ...patch };
    onPick(joinClock(next.hour, next.minute, next.pm));
  };
  return (
    <>
      <select id={idBase} aria-label={`${label} hour`} className={SELECT} disabled={disabled} required={required} value={parts ? String(parts.hour) : ''} onChange={(e) => pick({ hour: Number(e.target.value) })}>
        <option value="" disabled>--</option>
        {HOURS.map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
      <span aria-hidden className="text-slate-400">:</span>
      <select aria-label={`${label} minute`} className={SELECT} disabled={disabled} value={parts?.minute ?? ''} onChange={(e) => pick({ minute: e.target.value })}>
        <option value="" disabled>--</option>
        {minuteOptions(parts?.minute ?? null).map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
      <select aria-label={`${label} AM or PM`} className={SELECT} disabled={disabled} value={parts ? (parts.pm ? 'PM' : 'AM') : ''} onChange={(e) => pick({ pm: e.target.value === 'PM' })}>
        <option value="" disabled>--</option>
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </>
  );
}

function useValue(value: BaseProps['value'], defaultValue: BaseProps['defaultValue']) {
  const controlled = value !== undefined;
  const [inner, setInner] = React.useState(String(defaultValue ?? ''));
  return [controlled ? String(value ?? '') : inner, controlled ? () => undefined : setInner] as const;
}

/** A 12-hour time box. Value "HH:MM" (24-hour), like `<input type="time">`. */
export const TimeInput12 = React.forwardRef<HTMLInputElement, BaseProps>(function TimeInput12(
  { value, defaultValue, onChange, name, id, disabled, required, className, error, ...rest }, ref,
) {
  const [current, setCurrent] = useValue(value, defaultValue);
  const label = (rest['aria-label'] as string | undefined) ?? 'Time';
  return (
    <div className="w-full">
      <div role="group" aria-label={label} aria-disabled={disabled || undefined} className={cn(SHELL, disabled && 'bg-slate-100 opacity-75', error && 'border-red-500', className)} data-time12>
        <ClockSelects clock={current} label={label} idBase={id} disabled={disabled} required={required} onPick={(v) => { setCurrent(v); fire(onChange, v, name, id, 'time'); }} />
      </div>
      <input ref={ref} type="hidden" name={name} value={current} />
      {error && <p className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
});

/** A date box and a 12-hour time box. Value "YYYY-MM-DDTHH:MM", like `<input type="datetime-local">`. */
export const DateTimeInput12 = React.forwardRef<HTMLInputElement, BaseProps>(function DateTimeInput12(
  { value, defaultValue, onChange, name, id, disabled, required, className, error, min, max, ...rest }, ref,
) {
  const [current, setCurrent] = useValue(value, defaultValue);
  const label = (rest['aria-label'] as string | undefined) ?? 'Date and time';
  const date = current.slice(0, 10);
  const clock = current.slice(11, 16);
  const emit = (d: string, c: string) => {
    const v = d ? `${d}T${c || '09:00'}` : '';
    setCurrent(v);
    fire(onChange, v, name, id, 'datetime-local');
  };
  return (
    <div className="w-full">
      <div className={cn('flex w-full flex-wrap items-center gap-2', className)} data-datetime12>
        <input
          id={id}
          type="date"
          aria-label={`${label} date`}
          disabled={disabled}
          required={required}
          min={min ? String(min).slice(0, 10) : undefined}
          max={max ? String(max).slice(0, 10) : undefined}
          value={date}
          onChange={(e) => emit(e.target.value, clock)}
          className={cn('h-10 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:bg-slate-100 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700', error && 'border-red-500')}
        />
        <div role="group" aria-label={`${label} time`} className={cn(SHELL, 'w-auto flex-none', disabled && 'bg-slate-100 opacity-75', error && 'border-red-500')}>
          <ClockSelects clock={clock} label={label} disabled={disabled || !date} required={required} onPick={(c) => emit(date, c)} />
        </div>
      </div>
      <input ref={ref} type="hidden" name={name} value={current} />
      {error && <p className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
});
