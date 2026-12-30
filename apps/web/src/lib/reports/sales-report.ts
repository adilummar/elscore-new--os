import { BUSINESS_TIMEZONE } from '@/lib/time';

export interface MonthFigures {
  leads: number; demosDone: number; demosMissed: number; demosCancelled: number; quoted: number; enrolled: number; collected: number;
  /** Paid in rupees. Never part of collected, which is in AED. */
  collectedInr: number;
}
export interface TeamRow extends MonthFigures {
  id: string | null; name: string; collectedBefore: number; openLeads: number; overdue: number;
  target: { type: string; value: number; valueInr?: number | null; progress: number | null } | null;
}
export interface WaitingLead { leadId: string; name: string; ownerId: string | null; since: string }
export interface WaitingList { count: number; leads: WaitingLead[] }
export type AttentionKey = 'overdueFollowUps' | 'notContacted' | 'noFollowUp' | 'demoNotQuoted' | 'paymentReturned' | 'noOwner';
export interface SalesReport {
  month: string; person: string | null; team: Array<{ id: string; name: string }>;
  figures: MonthFigures; before: MonthFigures; target: number | null; targetInr: number | null;
  rows: TeamRow[]; trend: Array<MonthFigures & { month: string }>;
  funnel: { leads: number; contacted: number; demoDone: number; quoted: number; enrolled: number };
  sources: Array<{ source: string; leads: number; enrolled: number }>;
  pipeline: Array<{ status: string; count: number }>;
  lost: { count: number; byStatus: Array<{ status: string; count: number }>; leads: Array<WaitingLead & { status: string; reason: string }> };
  attention: Record<AttentionKey, WaitingList>;
}

/** since: what the date on each line means, when the date says something useful. */
export const ATTENTION: Array<{ key: AttentionKey; title: string; since?: string }> = [
  { key: 'overdueFollowUps', title: 'Follow-ups overdue', since: 'was due' },
  { key: 'notContacted', title: 'New leads not contacted for a day', since: 'came in' },
  { key: 'noFollowUp', title: 'Open leads with no next follow-up' },
  { key: 'demoNotQuoted', title: 'Demo done, no quotation' },
  { key: 'paymentReturned', title: 'Payments sent back by Finance', since: 'sent back' },
  { key: 'noOwner', title: 'Leads with no owner', since: 'came in' },
];

const SOURCES: Record<string, string> = {
  META_FACEBOOK: 'Facebook', INSTAGRAM: 'Instagram', GOOGLE: 'Google', WEBSITE: 'Website', REFERRAL: 'Referral', DIRECT: 'Direct', OTHER: 'Other',
};
export const sourceLabel = (source: string) => SOURCES[source] ?? source;

/** "December 2026" from "2026-12". */
export function monthLabel(month: string, style: 'long' | 'short' = 'long'): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: style, year: 'numeric', timeZone: 'UTC' });
}

/** This month and the eleven before it, newest first. A month opened by address is kept in the list. */
export function monthOptions(selected?: string, now = new Date()): string[] {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).split('-').map(Number) as [number, number];
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
  return selected && !months.includes(selected) ? [...months, selected].sort().reverse() : months;
}

export const isMonth = (value: string | undefined): value is string => /^20\d{2}-(0[1-9]|1[0-2])$/.test(value ?? '');

/** "AED 1,200", with fils only when there are some. */
export const aed = (amount: number): string => money('AED', amount);
export const inr = (amount: number): string => money('INR', amount);

function money(currency: string, amount: number): string {
  return `${amount < 0 ? '-' : ''}${currency} ${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export const percent = (part: number, whole: number): string => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '-');

/** A target of money is read against what was collected; a target in percent comes worked out from the server. */
export function targetText(row: Pick<TeamRow, 'target' | 'collected' | 'collectedInr'>): { target: string; reached: string } {
  if (!row.target) return { target: 'Not set', reached: '-' };
  const { type, value, valueInr, progress } = row.target;
  if (type !== 'REVENUE_AED') return { target: `${value}% of leads`, reached: `${Math.round((progress ?? 0) * 100)}%` };
  // Each currency has its own target. Nothing is converted.
  const parts = [
    ...(value > 0 ? [[aed(value), percent(row.collected, value), 'AED']] : []),
    ...(valueInr ? [[inr(valueInr), percent(row.collectedInr, valueInr), 'INR']] : []),
  ];
  return {
    target: parts.map((p) => p[0]).join(', '),
    reached: parts.length > 1 ? parts.map((p) => `${p[2]} ${p[1]}`).join(', ') : parts[0]?.[1] ?? '-',
  };
}

/** Excel runs a cell that starts with one of these as a formula, so a name like that is kept as text. */
const cell = (value: string | number) => {
  const text = typeof value === 'string' && /^[=+\-@\t\r]./.test(value) ? `'${value}` : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function teamCsv(report: Pick<SalesReport, 'rows'>): string {
  const head = ['Person', 'New leads', 'Demos done', 'Demos missed', 'Demos cancelled', 'Families quoted', 'Enrolled', 'Collected (AED)', 'Collected (INR)', 'Collected last month (AED)', 'Target', 'Target reached', 'Open leads', 'Follow-ups overdue'];
  const rows = report.rows.map((r) => {
    const t = targetText(r);
    return [r.name, r.leads, r.demosDone, r.demosMissed, r.demosCancelled, r.quoted, r.enrolled, r.collected, r.collectedInr, r.collectedBefore, t.target, t.reached, r.openLeads, r.overdue];
  });
  return [head, ...rows].map((line) => line.map(cell).join(',')).join('\r\n');
}
