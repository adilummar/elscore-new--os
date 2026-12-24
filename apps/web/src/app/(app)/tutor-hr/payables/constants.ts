/** Badge variant per payable run status (PayrollRunStatus). */
export const RUN_STATUS_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  DRAFT: 'warning',
  FINALIZED: 'success',
  CANCELLED: 'default',
};

export const RUN_STATUS_LABEL: Record<string, string> = { DRAFT: 'Draft', FINALIZED: 'Finalized', CANCELLED: 'Cancelled' };

export const PAYMENT_LABEL: Record<string, string> = { UNPAID: 'Unpaid', PARTIALLY_PAID: 'Partially paid', PAID: 'Paid' };
export const PAYMENT_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  UNPAID: 'warning',
  PARTIALLY_PAID: 'info',
  PAID: 'success',
};

/** Where a tutor's pay stands in Finance once HR finalizes the run (API: item.finance.stage). */
export const FINANCE_STAGE: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'danger' | 'info' }> = {
  WAITING_FOR_FINANCE: { label: 'Waiting for Finance check', variant: 'warning' },
  SENT_BACK: { label: 'Sent back by Finance', variant: 'danger' },
  REJECTED: { label: 'Rejected by Finance', variant: 'danger' },
  CANCELLED: { label: 'Cancelled in Finance', variant: 'default' },
  TO_PAY: { label: 'Checked, to pay', variant: 'info' },
  PARTIALLY_PAID: { label: 'Partially paid', variant: 'info' },
  PAID: { label: 'Paid', variant: 'success' },
};

export const fmtMoney = (v: unknown, currency = 'AED') => `${currency} ${Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Money per currency. INR and AED are never added together. */
export const fmtTotals = (totals?: Array<{ currency: string; amount: string }>) => (totals?.length ? totals.map((t) => fmtMoney(t.amount, t.currency)).join(' + ') : '—');
export const fmtHours = (minutes: number) => `${(minutes / 60).toFixed(2)} h`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Calendar dates are read as text, so no timezone can move them by a day. */
const parts = (v: unknown) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})($|T)/.exec(String(v ?? ''));
  return m && MONTHS[Number(m[2]) - 1] ? { y: m[1], m: MONTHS[Number(m[2]) - 1], d: Number(m[3]) } : null;
};
/** "2026-12-10" as "10 Dec 2026". */
export const fmtDay = (v: unknown) => {
  const p = parts(v);
  return p ? `${p.d} ${p.m} ${p.y}` : String(v || '—');
};
/** "1 – 31 Dec 2026"; the month and year are repeated only when they differ, and a single day is one date. */
export const fmtPeriod = (start: string, end: string) => {
  const a = parts(start);
  const b = parts(end);
  if (!a || !b) return `${start} to ${end}`;
  if (start === end) return fmtDay(start);
  const from = a.y !== b.y ? `${a.d} ${a.m} ${a.y}` : a.m !== b.m ? `${a.d} ${a.m}` : `${a.d}`;
  return `${from} – ${b.d} ${b.m} ${b.y}`;
};

export type TutorGroup = { key: string; name: string; currency: string; minutes: number; amount: number; items: any[] };
/** One line per tutor and currency, the same split Finance gets its expenses in. Money is added in whole cents. */
export const groupByTutor = (items: any[]): TutorGroup[] => {
  const groups = new Map<string, TutorGroup & { cents: number }>();
  for (const i of items) {
    const key = `${i.tutorId}|${i.currency}`;
    const name = [i.tutor?.employee?.firstName, i.tutor?.employee?.lastName].filter(Boolean).join(' ') || i.tutor?.email || '—';
    const g = groups.get(key) ?? { key, name, currency: i.currency, minutes: 0, amount: 0, cents: 0, items: [] as any[] };
    g.minutes += i.workedMinutes;
    g.cents += Math.round(Number(i.amount) * 100);
    g.items.push(i);
    groups.set(key, g);
  }
  return [...groups.values()].map(({ cents, ...g }) => ({ ...g, amount: cents / 100 })).sort((a, b) => a.name.localeCompare(b.name));
};
