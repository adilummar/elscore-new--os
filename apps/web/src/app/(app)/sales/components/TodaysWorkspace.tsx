'use client';

import * as React from 'react';
import Link from 'next/link';
import { CalendarClock, FileText, Phone, UserPlus, Wallet, type LucideIcon } from 'lucide-react';

import { Card } from '@/components/ui/Card';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { lastPage, usePage } from '@/lib/pagination';
import { fmtIstDate, fmtIstTime, indiaTodayIso } from '@/lib/time';
import { cn } from '@/lib/utils';

import { KINDS, ofPerson, openCounts, peopleIn, type WorkItem, type WorkKind } from './todays-work';

const PAGE_SIZE = 10;
const ICONS: Record<WorkKind, { icon: LucideIcon; color: string }> = {
  followUp: { icon: Phone, color: 'bg-indigo-50 text-indigo-700' },
  demo: { icon: CalendarClock, color: 'bg-purple-50 text-purple-700' },
  lead: { icon: UserPlus, color: 'bg-blue-50 text-blue-700' },
  quotation: { icon: FileText, color: 'bg-amber-50 text-amber-700' },
  payment: { icon: Wallet, color: 'bg-emerald-50 text-emerald-700' },
};
const GROUPS = [
  { state: 'today', title: 'To do today', color: 'text-slate-900', empty: 'Nothing left for today.' },
  { state: 'late', title: 'Late', color: 'text-red-700', empty: '' },
  { state: 'done', title: 'Done today', color: 'text-emerald-700', empty: '' },
] as const;

/** A time of the day, the day it waits from, or "Today". */
function when(item: WorkItem, date: string): string {
  if (indiaTodayIso(new Date(item.at)) !== date) return `${item.timed ? '' : 'Since '}${fmtIstDate(item.at, false)}`;
  return item.timed ? fmtIstTime(item.at) : 'Today';
}

function Row({ item, date, own }: { item: WorkItem; date: string; own: boolean }) {
  const { icon: Icon, color } = ICONS[item.kind];
  return (
    <li>
      <Link href={item.href} className="flex min-h-[56px] items-center gap-3 px-4 py-2 text-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500">
        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', color)}><Icon className="h-4 w-4" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className="block break-words font-medium text-slate-900">{item.name}</span>
          <span className="block break-words text-xs text-slate-600">{[item.task, item.detail].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="max-w-[40%] shrink-0 text-right text-xs">
          <span className={cn('block font-medium tabular-nums', item.state === 'late' ? 'text-red-700' : 'text-slate-900')}>{when(item, date)}</span>
          {!own && <span className="block break-words text-slate-500">{item.owner}</span>}
        </span>
      </Link>
    </li>
  );
}

/** One part of the list. Each part has its own pages, so a long one does not push the next out of sight. */
function Group({ title, color, empty, rows, date, filter, own }: { own: boolean; filter: string; title: string; color: string; empty: string; rows: WorkItem[]; date: string }) {
  const topRef = React.useRef<HTMLElement>(null);
  const [chosen, setPage] = usePage(filter);
  const page = Math.min(chosen, lastPage(rows.length, PAGE_SIZE));
  return (
    <section ref={topRef} aria-label={title} className="scroll-mt-20 border-b border-slate-200 last:border-b-0">
      <h3 className={cn('bg-slate-50 px-4 py-2 text-sm font-semibold', color)}>{title} ({rows.length})</h3>
      {rows.length === 0 && <p className="px-4 py-4 text-sm text-slate-500">{empty}</p>}
      <ul className="divide-y divide-slate-100">
        {rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((i) => <Row key={i.id} item={i} date={date} own={own} />)}
      </ul>
      {rows.length > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} onChange={setPage} noun="tasks" topRef={topRef} className="border-t border-slate-100 p-4" />}
    </section>
  );
}

/** All the Sales work of the day in one list. `own`: the list holds one person's work, so no names of owners. */
export function TodaysWorkspace({ date, items, own = false }: { date: string; items: WorkItem[]; own?: boolean }) {
  const [person, setPerson] = React.useState('');
  const [kind, setKind] = React.useState<WorkKind | 'all'>('all');

  const mine = ofPerson(items, person);
  const counts = openCounts(mine);
  const shown = kind === 'all' ? mine : mine.filter((i) => i.kind === kind);

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <h2 className="text-base font-semibold text-slate-900">Today&apos;s workspace</h2>
        {!own && (
          <div className="w-48">
            <Select aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Whole team</option>
              {peopleIn(items).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
        )}
      </div>

      <div role="group" aria-label="Kind of work" className="flex flex-wrap gap-2 border-b border-slate-200 px-4 py-3">
        {[{ kind: 'all' as const, label: 'All' }, ...KINDS].map((k) => (
          <button
            key={k.kind}
            type="button"
            aria-pressed={kind === k.kind}
            onClick={() => setKind(k.kind)}
            className={cn(
              'min-h-[44px] rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 sm:min-h-[36px]',
              kind === k.kind ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
            )}
          >
            {k.label} <span className="tabular-nums">{counts[k.kind]}</span>
          </button>
        ))}
      </div>

      {GROUPS.map((g) => {
        const rows = shown.filter((i) => i.state === g.state);
        if (rows.length === 0 && !g.empty) return null;
        return <Group key={g.state} filter={`${kind}:${person}`} title={g.title} color={g.color} empty={g.empty} rows={rows} date={date} own={own} />;
      })}
    </Card>
  );
}
