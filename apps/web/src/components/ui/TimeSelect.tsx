import * as React from 'react';
import { Select } from './Select';

/** "14:30" -> "2:30 PM" */
export function formatTime12h(value: string): string {
  const [h, m] = value.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return value;
  const suffix = h < 12 ? 'AM' : 'PM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${m.toString().padStart(2, '0')} ${suffix}`;
}

type Period = 'AM' | 'PM';
interface Parts {
  hour: string; // "1".."12" or ""
  minute: string; // "00".."55" or ""
  period: Period | '';
}

function toParts(value: string): Parts {
  const [h, m] = (value || '').split(':').map(Number);
  if (!value || Number.isNaN(h) || Number.isNaN(m)) return { hour: '', minute: '', period: '' };
  return {
    hour: String(h % 12 === 0 ? 12 : h % 12),
    minute: m.toString().padStart(2, '0'),
    period: h < 12 ? 'AM' : 'PM',
  };
}

function fromParts({ hour, minute, period }: Parts): string {
  if (!hour || !minute || !period) return '';
  let h = Number(hour) % 12;
  if (period === 'PM') h += 12;
  return `${h.toString().padStart(2, '0')}:${minute}`;
}

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));

export interface TimeSelectProps {
  /** 24-hour "HH:mm", or empty. */
  value: string;
  onChange: (value: string) => void;
  /** Minutes between minute choices. Default 5. */
  minuteStep?: number;
  /** Put on the hour dropdown, so a <label htmlFor> points at it. */
  id?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Time picker as three dropdowns: hour (1–12), minute (5-minute steps) and AM/PM.
 * Replaces the browser's own time popup, which looks different in every
 * browser and opens as a cramped dark list in Chrome's dark mode.
 * The value stays 24-hour "HH:mm", so callers and the API are unchanged.
 */
export function TimeSelect({
  value,
  onChange,
  minuteStep = 5,
  id,
  required,
  disabled,
  className,
}: TimeSelectProps) {
  // Partly picked times (hour chosen, minute not yet) live here until complete.
  const [draft, setDraft] = React.useState<Parts>(() => toParts(value));
  React.useEffect(() => {
    // Follow the parent's value; a cleared value clears a complete draft but keeps a partial one.
    setDraft(prev => (value ? toParts(value) : fromParts(prev) ? toParts('') : prev));
  }, [value]);

  const minutes = React.useMemo(() => {
    const list = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) =>
      (i * minuteStep).toString().padStart(2, '0'),
    );
    // Keep a saved minute that is off the grid (e.g. 16:12) selectable.
    if (draft.minute && !list.includes(draft.minute)) {
      list.push(draft.minute);
      list.sort();
    }
    return list;
  }, [minuteStep, draft.minute]);

  const update = (patch: Partial<Parts>) => {
    const next: Parts = { ...draft, ...patch };
    // Picking an hour first fills sensible defaults: :00, and AM for 6–11, else PM.
    if (patch.hour && !next.minute) next.minute = '00';
    if (patch.hour && !next.period) {
      const h = Number(patch.hour);
      next.period = h >= 6 && h <= 11 ? 'AM' : 'PM';
    }
    setDraft(next);
    onChange(fromParts(next));
  };

  return (
    <div className={`flex items-center gap-1.5 ${className || ''}`}>
      <Select
        id={id}
        aria-label="Hour"
        required={required}
        disabled={disabled}
        value={draft.hour}
        onChange={e => update({ hour: e.target.value })}
        className="px-2"
      >
        <option value="">Hr</option>
        {HOURS.map(h => (
          <option key={h} value={h}>{h}</option>
        ))}
      </Select>
      <span className="text-slate-400 font-medium" aria-hidden="true">:</span>
      <Select
        aria-label="Minute"
        required={required}
        disabled={disabled}
        value={draft.minute}
        onChange={e => update({ minute: e.target.value })}
        className="px-2"
      >
        <option value="">Min</option>
        {minutes.map(m => (
          <option key={m} value={m}>{m}</option>
        ))}
      </Select>
      <Select
        aria-label="AM or PM"
        required={required}
        disabled={disabled}
        value={draft.period}
        onChange={e => update({ period: e.target.value as Period })}
        className="px-2"
      >
        <option value="">–</option>
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </Select>
    </div>
  );
}
