import { BUSINESS_TIMEZONE } from '@/lib/time';

import { personName } from './demo-access';

/** The filters above the demo list. They narrow what the chosen tab already shows. */
export interface DemoListFilters {
  search: string;
  /** YYYY-MM-DD, UAE days, both included. */
  from: string;
  to: string;
  /** An operational stage id, or empty for all. */
  stage: string;
  subject: string;
  tutor: string;
  coordinator: string;
  sort: 'newest' | 'oldest';
}

/** Newest class date first (owner request 2026-12-28). */
export const NO_DEMO_FILTERS: DemoListFilters = { search: '', from: '', to: '', stage: '', subject: '', tutor: '', coordinator: '', sort: 'newest' };

/** Picks demos where nobody is assigned yet. */
export const NOT_ASSIGNED = '__none__';

/** The stages in working order, as the list names them. */
export const DEMO_STAGES = [
  { id: 'VALID_DEMO', label: 'Valid Demo' },
  { id: 'PREPARATION', label: 'Preparation' },
  { id: 'TUTOR_ASSIGNED', label: 'Tutor Assigned' },
  { id: 'LINK_SHARED', label: 'Link Shared' },
  { id: 'PARENT_CONFIRMATION', label: 'Parent Confirmed' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'NOT_SHOW', label: 'No-Show' },
  { id: 'CANCELLED', label: 'Cancelled' },
  { id: 'RESCHEDULED', label: 'Rescheduled' },
] as const;

/** How many demos of the open tab are in each stage. */
export function demoStageCounts(demos: readonly any[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { operationalStage: stage } of demos) if (stage) counts[stage] = (counts[stage] ?? 0) + 1;
  return counts;
}

function staffName(person: any): string {
  if (!person) return '';
  const first = person.employee?.firstName ?? person.firstName;
  const last = person.employee?.lastName ?? person.lastName;
  return first ? personName(first, last, '') : person.email || '';
}

const unique = (names: string[]) => Array.from(new Set(names.filter(Boolean)));

export function demoSubjects(demo: any): string[] {
  return unique([demo.subject?.name, ...(demo.booking?.sessions ?? []).map((s: any) => s.subject?.name)]);
}

export function demoTutors(demo: any): string[] {
  const assigned = (demo.booking?.sessions ?? []).flatMap((s: any) => (s.tutorAssignments ?? []).map((a: any) => staffName(a.tutor)));
  return unique([staffName(demo.tutor), ...assigned]);
}

export function demoCoordinators(demo: any): string[] {
  return unique([staffName(demo.coordinator || demo.booking?.coordinator)]);
}

function uaeDay(value: string | null | undefined): string {
  const date = new Date(value ?? '');
  if (!value || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

const matches = (names: string[], wanted: string) => !wanted || (wanted === NOT_ASSIGNED ? names.length === 0 : names.includes(wanted));

export function applyDemoFilters<T extends Record<string, any>>(demos: readonly T[], f: DemoListFilters): T[] {
  const words = f.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const kept = demos.filter((demo) => {
    if (f.stage && demo.operationalStage !== f.stage) return false;
    if (words.length > 0) {
      const text = [personName(demo.student?.firstName, demo.student?.lastName, ''), demo.businessId, demo.booking?.businessId].filter(Boolean).join(' ').toLowerCase();
      if (!words.every((word) => text.includes(word))) return false;
    }
    if (f.from || f.to) {
      const day = uaeDay(demo.scheduledAt);
      if (!day || (f.from && day < f.from) || (f.to && day > f.to)) return false;
    }
    return matches(demoSubjects(demo), f.subject) && matches(demoTutors(demo), f.tutor) && matches(demoCoordinators(demo), f.coordinator);
  });

  const direction = f.sort === 'oldest' ? 1 : -1;
  const time = (demo: T) => new Date(demo.scheduledAt ?? '').getTime();
  // A demo without a time goes last either way.
  return kept.sort((a, b) => {
    const [x, y] = [time(a), time(b)];
    if (Number.isNaN(x) || Number.isNaN(y)) return Number(Number.isNaN(x)) - Number(Number.isNaN(y));
    return (x - y) * direction;
  });
}

/** Names to offer in a filter, from the demos on screen; the chosen one stays even when this tab has none of it. */
export function filterOptions(demos: readonly any[], names: (demo: any) => string[], chosen: string): string[] {
  const all = demos.flatMap(names);
  if (chosen && chosen !== NOT_ASSIGNED) all.push(chosen);
  return unique(all).sort((a, b) => a.localeCompare(b));
}

/** How many filters are narrowing the list. The order is not a filter. */
export function activeFilterCount(f: DemoListFilters): number {
  return [f.search.trim(), f.from, f.to, f.stage, f.subject, f.tutor, f.coordinator].filter(Boolean).length;
}
