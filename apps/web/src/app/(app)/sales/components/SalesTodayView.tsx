import * as React from 'react';
import Link from 'next/link';

import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { fetchApi } from '@/lib/api/client';
import { aed, inr, type MonthFigures } from '@/lib/reports/sales-report';
import { fmtIstTime, fmtLongDay } from '@/lib/time';
import { cn } from '@/lib/utils';

type DayFigures = MonthFigures & { followUpsDone: number };
interface SalesToday {
  date: string; figures: DayFigures; yesterday: DayFigures; overdueBefore: number; quotationsToVerify: number;
  demos: { count: number; list: Array<{ id: string; at: string; status: string; student: string; subject: string; owner: string }> };
  followUps: { count: number; list: Array<{ id: string; leadId: string; at: string; name: string; owner: string }> };
  rows: Array<DayFigures & { id: string | null; name: string; demosToday: number; followUpsLeft: number }>;
}

const DEMO_STATUS: Record<string, string> = { SCHEDULED: 'Booked', ASSIGNED: 'Tutor assigned', IN_PROGRESS: 'Running', COMPLETED: 'Done', NO_SHOW: 'Missed', CANCELLED: 'Cancelled' };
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

function Line({ href, at, name, detail, end }: { href: string; at: string; name: string; detail: string; end?: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-[44px] items-center gap-3 px-4 py-2 text-sm hover:bg-slate-50">
        <span className="w-24 shrink-0 tabular-nums text-slate-600">{fmtIstTime(at)}</span>
        <span className="min-w-0 flex-1">
          <span className="block break-words font-medium text-slate-900">{name}</span>
          <span className="block text-xs text-slate-500">{detail}</span>
        </span>
        {end && <span className="shrink-0 text-xs font-medium text-slate-600">{end}</span>}
      </Link>
    </li>
  );
}

/** What the Sales Head opens on: today, by the day in India. */
export async function SalesTodayView() {
  let day: SalesToday;
  try {
    day = (await fetchApi<{ data: SalesToday }>('/analytics/sales-reports/today')).data;
  } catch (e) {
    return <Alert variant="error">Today&apos;s overview did not load. {e instanceof Error ? e.message : ''}</Alert>;
  }

  const { figures: f, yesterday: y, demos, followUps } = day;
  const cards = [
    { label: 'New leads', value: f.leads, before: y.leads },
    { label: 'Follow-ups done', value: f.followUpsDone, before: y.followUpsDone, note: `${followUps.count} left today` },
    { label: 'Demos done', value: f.demosDone, before: y.demosDone, note: `${demos.count - f.demosCancelled} planned today` },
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

      {day.quotationsToVerify > 0 && (
        <Link href="/sales/quotations" className="flex min-h-[44px] items-center justify-between gap-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100">
          <span>{day.quotationsToVerify} {day.quotationsToVerify === 1 ? 'quotation' : 'quotations'} to verify</span>
          <span>Check</span>
        </Link>
      )}

      {day.overdueBefore > 0 && (
        <Link href="/reports" className="flex min-h-[44px] items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-100">
          <span>{day.overdueBefore} {day.overdueBefore === 1 ? 'follow-up' : 'follow-ups'} overdue from earlier days</span>
          <span>See them</span>
        </Link>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section title={`Demos today (${demos.count})`} href="/demos?view=today" link="All demos today">
          {demos.count === 0 && <p className="px-4 py-6 text-sm text-slate-500">No demos today.</p>}
          <ul className="divide-y divide-slate-100">
            {demos.list.map((d) => <Line key={d.id} href={`/demos/${d.id}`} at={d.at} name={d.student} detail={[d.subject, d.owner].filter(Boolean).join(', ')} end={DEMO_STATUS[d.status] ?? d.status} />)}
          </ul>
          {demos.count > demos.list.length && <p className="border-t border-slate-100 px-4 py-2.5 text-sm text-slate-500">and {demos.count - demos.list.length} more</p>}
        </Section>

        <Section title={`Follow-ups left today (${followUps.count})`} href="/follow-ups" link="All follow-ups">
          {followUps.count === 0 && <p className="px-4 py-6 text-sm text-slate-500">None left today.</p>}
          <ul className="divide-y divide-slate-100">
            {followUps.list.map((x) => <Line key={x.id} href={`/leads/${x.leadId}`} at={x.at} name={x.name} detail={x.owner} />)}
          </ul>
          {followUps.count > followUps.list.length && <p className="border-t border-slate-100 px-4 py-2.5 text-sm text-slate-500">and {followUps.count - followUps.list.length} more</p>}
        </Section>
      </div>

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
