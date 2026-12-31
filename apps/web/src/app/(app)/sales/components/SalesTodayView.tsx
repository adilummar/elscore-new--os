import * as React from 'react';
import Link from 'next/link';

import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { plainError } from '@/lib/errors/plain-error';
import { fetchApi } from '@/lib/api/client';
import { aed, inr, type MonthFigures } from '@/lib/reports/sales-report';
import { fmtLongDay } from '@/lib/time';
import { cn } from '@/lib/utils';

import { TodaysWorkspace } from './TodaysWorkspace';
import type { WorkItem } from './todays-work';

type DayFigures = MonthFigures & { followUpsDone: number };
interface SalesToday {
  date: string; figures: DayFigures; yesterday: DayFigures; demosToday: number; followUpsLeft: number;
  rows: Array<DayFigures & { id: string | null; name: string; demosToday: number; followUpsLeft: number }>;
}

/** AED, and the rupees next to it when there are any. */
const collected = (f: MonthFigures) => (f.collectedInr ? `${aed(f.collected)} + ${inr(f.collectedInr)}` : aed(f.collected));
const number = 'text-right tabular-nums whitespace-nowrap';

function Section({ title, href, link, children }: { title: string; href?: string; link?: string; children: React.ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {href && <Link href={href} className="text-sm font-medium text-brand-700 hover:underline">{link}</Link>}
      </div>
      {children}
    </Card>
  );
}

/** What the Sales Head opens on: today, by the day in India. */
export async function SalesTodayView() {
  let day: SalesToday;
  let work: { items: WorkItem[] } | null;
  try {
    [day, work] = await Promise.all([
      fetchApi<{ data: SalesToday }>('/analytics/sales-reports/today').then((r) => r.data),
      // The figures still show when only the list fails.
      fetchApi<{ data: { items: WorkItem[] } }>('/analytics/sales-reports/today/work').then((r) => r.data).catch(() => null),
    ]);
  } catch (e) {
    return <Alert variant="error">{plainError(e, 'Could not load today\'s overview.')}</Alert>;
  }

  const { figures: f, yesterday: y } = day;
  const cards = [
    { label: 'New leads', value: f.leads, before: y.leads },
    { label: 'Follow-ups done', value: f.followUpsDone, before: y.followUpsDone, note: `${day.followUpsLeft} left today` },
    { label: 'Demos done', value: f.demosDone, before: y.demosDone, note: `${day.demosToday} planned today` },
    { label: 'Families quoted', value: f.quoted, before: y.quoted },
    { label: 'Enrolled', value: f.enrolled, before: y.enrolled },
    { label: 'Collected', value: collected(f), before: collected(y) },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Today</h1>
        <p className="mt-1 text-sm text-slate-600">{fmtLongDay(`${day.date}T08:00:00Z`)}</p>
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {cards.map((c) => (
          <Card key={c.label} className="p-4">
            <dt className="text-sm text-slate-600">{c.label}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{c.value}</dd>
            {c.note && <dd className="mt-1 text-xs text-slate-600">{c.note}</dd>}
            <dd className="mt-1 text-xs text-slate-500">Yesterday: {c.before}</dd>
          </Card>
        ))}
      </dl>

      {work ? <TodaysWorkspace date={day.date} items={work.items} /> : <Alert variant="error">Today&apos;s workspace did not load. Refresh the page.</Alert>}

      <Section title="Team today" href="/reports" link="Monthly report">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              {['New leads', 'Follow-ups done', 'Left', 'Demos', 'Quoted', 'Enrolled', 'Collected'].map((h) => <TableHead key={h} className="whitespace-nowrap text-right">{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {day.rows.map((r) => (
              <TableRow key={r.id ?? 'others'}>
                <TableCell className="min-w-[8rem] font-medium">{r.name}</TableCell>
                <TableCell className={number}>{r.leads}</TableCell>
                <TableCell className={number}>{r.followUpsDone}</TableCell>
                <TableCell className={number}>{r.followUpsLeft}</TableCell>
                <TableCell className={number}>{r.demosToday}</TableCell>
                <TableCell className={number}>{r.quoted}</TableCell>
                <TableCell className={number}>{r.enrolled}</TableCell>
                <TableCell className={cn(number, 'font-semibold')}>{collected(r)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
    </div>
  );
}
