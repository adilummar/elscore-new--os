"use client";

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { BUSINESS_LOCALE, BUSINESS_TIMEZONE } from '@/lib/time';
import { getDemos, getDemosSummary } from '@/app/(app)/demos/actions';
import {
  Banner, Empty, FOCUS, ListSkeleton, MUTED, PANEL, PageHeader, Section, StatTile, StatusChip, linkButton,
} from '@/app/(app)/mentoring/mentoring-ui';
import type { ChipTone } from '@/app/(app)/mentoring/mentoring-ui';
import { STAGE_LABEL, toTodayDemo, type TodayDemo } from './demo-home-view';
import { plainWords } from '@/lib/plain-words';

interface Summary {
  today: number; upcoming: number; completedToday: number; pending: number; readyForSales: number; unassigned: number; myQueue: number; overdue: number;
}

const STAGE_TONE: Record<string, ChipTone> = { COMPLETED: 'success', NOT_SHOW: 'danger', CANCELLED: 'neutral', RESCHEDULED: 'info', PARENT_CONFIRMATION: 'info', LINK_SHARED: 'info' };

/**
 * The home of the Demo team (Demo Head, Demo Admin, Demo Coordinator): the demos of the day, and the queues that wait on someone,
 * each opening the matching tab of the Demos page. Amber marks work that waits on the team.
 */
export default function DemoHome() {
  const [summary, setSummary] = React.useState<Summary | null>(null);
  const [today, setToday] = React.useState<TodayDemo[] | null>(null);
  const [failed, setFailed] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    const [s, list] = await Promise.allSettled([getDemosSummary(), getDemos({ view: 'today' })]);
    if (s.status === 'fulfilled') setSummary((s.value?.data ?? s.value) as Summary);
    if (list.status === 'fulfilled') {
      const rows: any[] = Array.isArray(list.value) ? list.value : list.value?.data ?? [];
      setToday(rows.slice().sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt))).map(toTodayDemo));
    }
    setFailed([s.status === 'rejected' && 'the demo counts', list.status === 'rejected' && "today's demos"].filter((x): x is string => Boolean(x)));
    setLoading(false);
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  // The date is written in the browser only: server and browser format dates differently, which broke hydration.
  const [dateLabel, setDateLabel] = React.useState('');
  React.useEffect(() => {
    setDateLabel(new Date().toLocaleDateString(BUSINESS_LOCALE, { weekday: 'long', day: 'numeric', month: 'long', timeZone: BUSINESS_TIMEZONE }));
  }, []);

  const n = (v: number | undefined) => (summary ? v ?? 0 : '–');
  const tile = (key: keyof Summary, label: string, view: string, hint?: string, urgent = false) => (
    <StatTile value={n(summary?.[key])} label={label} hint={hint} attention={urgent && (summary?.[key] ?? 0) > 0} href={`/demos?view=${view}`} testId={`tile-${view}`} />
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <PageHeader
        title="Demos today"
        subtitle={dateLabel}
        actions={<Link href="/demos" className={linkButton('primary')}>Open Demos <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
      />

      {failed.length > 0 && <Banner tone="error" onRetry={load}>We could not load {failed.join(' and ')}.</Banner>}

      <Section title="Needs attention">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tile('overdue', 'Outcome not recorded', 'overdue', 'Demo time has passed', true)}
          {tile('pending', 'No tutor yet', 'pending', 'Scheduled, tutor not assigned', true)}
          {tile('unassigned', 'No coordinator', 'unassigned', undefined, true)}
          {tile('readyForSales', 'Ready for Sales', 'ready_for_sales', 'Link shared, parent not confirmed')}
        </div>
      </Section>

      <Section title="Overview">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tile('today', 'Today', 'today')}
          {tile('completedToday', 'Completed today', 'completed')}
          {tile('upcoming', 'Upcoming', 'upcoming')}
          {tile('myQueue', 'My queue', 'my_queue')}
        </div>
      </Section>

      <Section title="Today's demos" aside={<button type="button" onClick={load} className={`inline-flex min-h-11 items-center gap-1 rounded px-2 ${FOCUS}`}><RefreshCw className="h-4 w-4" aria-hidden="true" />Refresh</button>}>
        {loading && !today ? (
          <ListSkeleton rows={4} label="Loading today's demos" />
        ) : !today ? null : today.length === 0 ? (
          <Empty title="No demos today">Upcoming demos are in the Demos page.</Empty>
        ) : (
          <ul className={`${PANEL} divide-y divide-slate-100`} data-testid="demos-today">
            {today.map((d) => (
              <li key={d.id}>
                <Link href={`/demos/${d.id}`} className={`flex items-center gap-3 px-4 py-3 hover:bg-slate-50 ${FOCUS}`}>
                  <span className="w-16 shrink-0 text-sm font-medium tabular-nums text-slate-900">{d.time}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-slate-900">{d.student}</span>
                    <span className={`block truncate text-xs ${MUTED}`}>
                      {d.subject} · {d.tutor ?? <span className="font-medium text-amber-800">No tutor yet</span>}
                    </span>
                  </span>
                  <StatusChip tone={STAGE_TONE[d.stage] ?? 'neutral'}>{STAGE_LABEL[d.stage] ?? plainWords(d.status)}</StatusChip>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
