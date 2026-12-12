import { businessTodayIso } from '@/lib/time';

export type FollowUpDue = 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'COMPLETED' | 'CANCELLED';

export const FOLLOW_UP_TABS = [
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'TODAY', label: 'Today' },
  { value: 'UPCOMING', label: 'Upcoming' },
  { value: 'DONE', label: 'Done' },
] as const;

export const DUE_LABEL: Record<FollowUpDue, { label: string; variant: 'danger' | 'warning' | 'info' | 'success' | 'default' }> = {
  OVERDUE: { label: 'Overdue', variant: 'danger' },
  TODAY: { label: 'Due today', variant: 'warning' },
  UPCOMING: { label: 'Upcoming', variant: 'info' },
  COMPLETED: { label: 'Done', variant: 'success' },
  CANCELLED: { label: 'Cancelled', variant: 'default' },
};

/** Where a follow-up stands now. "Today" is the business day (UAE). */
export function followUpDue(f: { status: string; scheduledAt: string | Date }, now: Date = new Date()): FollowUpDue {
  if (f.status === 'COMPLETED' || f.status === 'CANCELLED') return f.status;
  const at = new Date(f.scheduledAt);
  if (at.getTime() < now.getTime()) return 'OVERDUE';
  return businessTodayIso(at) === businessTodayIso(now) ? 'TODAY' : 'UPCOMING';
}

const pad = (n: number) => String(n).padStart(2, '0');
const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** One-tap times for the follow-up form, as datetime-local values in the browser's time. */
export function quickTimes(now: Date = new Date()): { label: string; value: string }[] {
  const inHour = new Date(now.getTime() + 60 * 60_000);
  inHour.setMinutes(Math.ceil(inHour.getMinutes() / 5) * 5, 0, 0);
  const at = (days: number, hour: number) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d; };
  const out = [{ label: 'In 1 hour', value: local(inHour) }];
  if (now.getHours() < 17) out.push({ label: 'This evening', value: local(at(0, 18)) });
  out.push({ label: 'Tomorrow 10 AM', value: local(at(1, 10)) });
  out.push({ label: 'In 3 days', value: local(at(3, 10)) });
  out.push({ label: 'Next week', value: local(at(7, 10)) });
  return out;
}

/** "Asha Rao" from the person a follow-up is assigned to: their name, else their email. */
export function personName(u?: { email?: string; employee?: { firstName?: string; lastName?: string } | null } | null): string {
  if (!u) return '';
  const n = `${u.employee?.firstName ?? ''} ${u.employee?.lastName ?? ''}`.trim();
  return n || u.email || '';
}
