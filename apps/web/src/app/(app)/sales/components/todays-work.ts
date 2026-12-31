export type WorkKind = 'followUp' | 'demo' | 'lead' | 'quotation' | 'payment';

/** One piece of work, as the API sends it (sales-work.service.ts). */
export interface WorkItem {
  id: string;
  kind: WorkKind;
  task: string;
  name: string;
  detail: string;
  at: string;
  timed: boolean;
  state: 'today' | 'late' | 'done';
  ownerId: string | null;
  owner: string;
  href: string;
}

export const KINDS: Array<{ kind: WorkKind; label: string }> = [
  { kind: 'followUp', label: 'Follow-ups' },
  { kind: 'demo', label: 'Demos' },
  { kind: 'lead', label: 'Leads' },
  { kind: 'quotation', label: 'Quotations' },
  { kind: 'payment', label: 'Payments' },
];

const NO_OWNER = 'none';
const ownerKey = (i: WorkItem) => i.ownerId ?? NO_OWNER;

/** The people who have work in the list, by name. "No owner" comes last. */
export function peopleIn(items: WorkItem[]): Array<{ id: string; name: string }> {
  const people = new Map(items.map((i) => [ownerKey(i), i.owner]));
  return [...people].map(([id, name]) => ({ id, name })).sort((a, b) => Number(a.id === NO_OWNER) - Number(b.id === NO_OWNER) || a.name.localeCompare(b.name));
}

export const ofPerson = (items: WorkItem[], person: string) => (person ? items.filter((i) => ownerKey(i) === person) : items);

/** How much of each kind is still to do. */
export function openCounts(items: WorkItem[]): Record<WorkKind | 'all', number> {
  const counts = { all: 0, followUp: 0, demo: 0, lead: 0, quotation: 0, payment: 0 };
  for (const i of items) {
    if (i.state === 'done') continue;
    counts.all += 1;
    counts[i.kind] += 1;
  }
  return counts;
}
