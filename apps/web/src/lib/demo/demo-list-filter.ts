import { BUSINESS_TIMEZONE } from '@/lib/time';

import { personName } from './demo-access';

/** The filters above the demo list. They narrow what the chosen tab and stage already show. */
export interface DemoListFilters {
  search: string;
  /** YYYY-MM-DD, UAE days, both included. */
  from: string;
  to: string;
  subject: string;
  tutor: string;
  coordinator: string;
  sort: 'newest' | 'oldest';
}

/** Newest class date first (owner request 2026-12-28). */
export const NO_DEMO_FILTERS: DemoListFilters = { search: '', from: '', to: '', subject: '', tutor: '', coordinator: '', sort: 'newest' };

/** Picks demos where nobody is assigned yet. */
export const NOT_ASSIGNED = '__none__';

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
  return [f.search.trim(), f.from, f.to, f.subject, f.tutor, f.coordinator].filter(Boolean).length;
}
