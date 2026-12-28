'use client';

import * as React from 'react';
import { Search } from 'lucide-react';

import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import {
  activeFilterCount,
  DEMO_STAGES,
  demoCoordinators,
  demoStageCounts,
  demoSubjects,
  demoTutors,
  filterOptions,
  NO_DEMO_FILTERS,
  NOT_ASSIGNED,
  type DemoListFilters,
} from '@/lib/demo/demo-list-filter';

export function DemoListFilterBar({ demos, shown, filters, onChange }: { demos: any[]; shown: number; filters: DemoListFilters; onChange: (filters: DemoListFilters) => void }) {
  const set = (change: Partial<DemoListFilters>) => onChange({ ...filters, ...change });
  const active = activeFilterCount(filters);
  const stageCounts = demoStageCounts(demos);
  const options = (names: (demo: any) => string[], chosen: string) =>
    filterOptions(demos, names, chosen).map((name) => (
      <option key={name} value={name}>
        {name}
      </option>
    ));

  return (
    <div className="border-b border-slate-200 p-4 space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3">
        <div className="relative sm:col-span-2 2xl:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <Input value={filters.search} onChange={(e) => set({ search: e.target.value })} placeholder="Student or demo number" aria-label="Search demos" className="pl-9" />
        </div>
        <Select value={filters.stage} onChange={(e) => set({ stage: e.target.value })} aria-label="Stage" className={filters.stage ? 'border-brand-600 bg-brand-50 font-medium' : undefined}>
          <option value="">All stages</option>
          {DEMO_STAGES.map((stage) => (
            <option key={stage.id} value={stage.id}>
              {`${stage.label} (${stageCounts[stage.id] ?? 0})`}
            </option>
          ))}
        </Select>
        <Select value={filters.subject} onChange={(e) => set({ subject: e.target.value })} aria-label="Subject">
          <option value="">All subjects</option>
          {options(demoSubjects, filters.subject)}
        </Select>
        <Select value={filters.tutor} onChange={(e) => set({ tutor: e.target.value })} aria-label="Tutor">
          <option value="">All tutors</option>
          <option value={NOT_ASSIGNED}>No tutor yet</option>
          {options(demoTutors, filters.tutor)}
        </Select>
        <Select value={filters.coordinator} onChange={(e) => set({ coordinator: e.target.value })} aria-label="Coordinator">
          <option value="">All coordinators</option>
          <option value={NOT_ASSIGNED}>No coordinator yet</option>
          {options(demoCoordinators, filters.coordinator)}
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
        <label className="flex items-center gap-2">
          From
          <Input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} className="w-40" />
        </label>
        <label className="flex items-center gap-2">
          To
          <Input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} className="w-40" />
        </label>
        <div className="w-40">
          <Select value={filters.sort} onChange={(e) => set({ sort: e.target.value as DemoListFilters['sort'] })} aria-label="Order">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </Select>
        </div>
        <span className="ml-auto" aria-live="polite">
          {active > 0 ? `${shown} of ${demos.length} demos` : `${demos.length} demos`}
        </span>
        {active > 0 && (
          <button type="button" onClick={() => onChange({ ...NO_DEMO_FILTERS, sort: filters.sort })} className="font-medium text-blue-600 hover:text-blue-700 hover:underline">
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}
