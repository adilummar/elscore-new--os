import * as React from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';

import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { fetchApi } from '@/lib/api/client';
import { leadStatusLabel } from '@/lib/leads/lead-status';
import { aed, inr, ATTENTION, isMonth, monthLabel, percent, sourceLabel, targetText, type MonthFigures, type SalesReport } from '@/lib/reports/sales-report';
import { fmtIstDate } from '@/lib/time';
import { cn } from '@/lib/utils';

import { SalesReportControls } from './SalesReportControls';

function Section({ title, note, children, className }: { title: string; note?: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn('overflow-hidden', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-slate-200 px-4 py-3">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {note && <p className="text-xs text-slate-500">{note}</p>}
      </div>
      {children}
    </Card>
  );
}

/** Twelve columns have to fit beside the menu on a laptop. */
const tight = '[&_td]:px-2 [&_th]:px-2 [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4 [&_th]:tracking-normal';
const number = 'text-right tabular-nums whitespace-nowrap';

export async function SalesHeadReportsView({ searchParams }: { searchParams: { month?: string; person?: string } }) {
  const query = new URLSearchParams();
  if (isMonth(searchParams.month)) query.set('month', searchParams.month);
  if (searchParams.person) query.set('person', searchParams.person);

  let report: SalesReport;
  try {
    report = (await fetchApi<{ data: SalesReport }>(`/analytics/sales-reports/overview?${query}`)).data;
  } catch (e) {
    return <Alert variant="error">The Sales report did not load. {e instanceof Error ? e.message : ''}</Alert>;
  }

  const { figures, before, funnel } = report;
  const lastMonth = monthLabel(report.trend[report.trend.length - 2]?.month ?? report.month, 'short');
  const nameOf = new Map(report.team.map((t) => [t.id, t.name]));
  const owner = (id: string | null) => (id ? nameOf.get(id) ?? 'Not in Sales' : 'No owner');
  const personLink = (id: string) => `/reports?${new URLSearchParams({ month: report.month, person: id })}`;

  const cards: Array<{ label: string; value: string; of: keyof MonthFigures; money?: boolean; note?: string }> = [
    { label: 'Collected', of: 'collected', money: true, value: aed(figures.collected), note: [...(report.target ? [`${percent(figures.collected, report.target)} of ${aed(report.target)} target`] : report.targetInr ? [] : ['No target set']), ...(figures.collectedInr ? [`${inr(figures.collectedInr)} in rupees`] : []), ...(report.targetInr ? [`${percent(figures.collectedInr, report.targetInr)} of ${inr(report.targetInr)} target`] : [])].join('. ') },
    { label: 'Enrolled', of: 'enrolled', value: String(figures.enrolled) },
    { label: 'New leads', of: 'leads', value: String(figures.leads) },
    { label: 'Demos done', of: 'demosDone', value: String(figures.demosDone), note: `${figures.demosMissed} missed, ${figures.demosCancelled} cancelled` },
    { label: 'Families quoted', of: 'quoted', value: String(figures.quoted) },
  ];
  const steps = [
    ['New leads', funnel.leads], ['Contacted', funnel.contacted], ['Demo done', funnel.demoDone], ['Quoted', funnel.quoted], ['Enrolled', funnel.enrolled],
  ] as const;
  const attention = ATTENTION.map((a) => ({ ...a, ...report.attention[a.key] })).filter((a) => a.count > 0);

  return (
    <div className="mb-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Sales report{report.person ? `: ${owner(report.person)}` : ''}
        </h1>
        <SalesReportControls report={{ month: report.month, person: report.person, team: report.team, rows: report.rows }} />
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {cards.map((c) => (
          <Card key={c.label} className="p-4">
            <dt className="text-sm text-slate-600">{c.label}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{c.value}</dd>
            <dd className="mt-1 text-xs text-slate-500">{lastMonth}: {c.money ? aed(before[c.of]) : before[c.of]}</dd>
            {c.note && <dd className="text-xs text-slate-500">{c.note}</dd>}
          </Card>
        ))}
      </dl>

      <Section title="Needs attention" note="As of now">
        {attention.length === 0 && <p className="px-4 py-6 text-sm text-slate-500">Nothing is waiting.</p>}
        <div className="divide-y divide-slate-100">
          {attention.map((a) => (
            <details key={a.key} className="group">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-3 px-4 py-2 text-sm hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" aria-hidden />
                <span className="flex-1 font-medium text-slate-800">{a.title}</span>
                <span className="text-base font-semibold tabular-nums text-slate-900">{a.count}</span>
              </summary>
              <ul className="px-4 pb-3 pl-11 text-sm">
                {a.leads.map((l) => (
                  <li key={l.leadId} className="flex flex-wrap items-center gap-x-3 py-1.5">
                    <Link href={`/leads/${l.leadId}`} className="font-medium text-brand-700 hover:underline">{l.name}</Link>
                    <span className="text-slate-500">{owner(l.ownerId)}{a.since ? `, ${a.since} ${fmtIstDate(l.since)}` : ''}</span>
                  </li>
                ))}
                {a.count > a.leads.length && <li className="py-1.5 text-slate-500">and {a.count - a.leads.length} more</li>}
              </ul>
            </details>
          ))}
        </div>
      </Section>

      <Section title="Team" note={monthLabel(report.month)}>
        <Table className={tight}>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              {['Collected', lastMonth, 'Target', 'Reached', 'Enrolled', 'Leads', 'Demos', 'Missed', 'Quoted', 'Open', 'Overdue'].map((h) => (
                <TableHead key={h} className="whitespace-nowrap text-right">{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.rows.map((r) => {
              const t = targetText(r);
              return (
                <TableRow key={r.id ?? 'others'} className={r.id && r.id === report.person ? 'bg-brand-50' : undefined}>
                  <TableCell className="min-w-[8rem] font-medium">
                    {r.id ? <Link href={personLink(r.id)} className="text-brand-700 hover:underline">{r.name}</Link> : r.name}
                  </TableCell>
                  <TableCell className={cn(number, 'font-semibold')}>{aed(r.collected)}{r.collectedInr !== 0 && <span className="block text-xs font-normal text-slate-600">{inr(r.collectedInr)}</span>}</TableCell>
                  <TableCell className={cn(number, 'text-slate-500')}>{aed(r.collectedBefore)}</TableCell>
                  <TableCell className={cn(number, 'text-slate-500')}>{r.id ? t.target : '-'}</TableCell>
                  <TableCell className={number}>{t.reached}</TableCell>
                  <TableCell className={number}>{r.enrolled}</TableCell>
                  <TableCell className={number}>{r.leads}</TableCell>
                  <TableCell className={number}>{r.demosDone}</TableCell>
                  <TableCell className={number}>{r.demosMissed}</TableCell>
                  <TableCell className={number}>{r.quoted}</TableCell>
                  <TableCell className={number}>{r.openLeads}</TableCell>
                  <TableCell className={cn(number, r.overdue > 0 && 'font-semibold text-red-700')}>{r.overdue}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Section title="How far new leads got">
          <ol className="space-y-3 p-4">
            {steps.map(([label, count]) => (
              <li key={label} className="text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-700">{label}</span>
                  <span className="tabular-nums text-slate-900"><strong>{count}</strong> <span className="text-slate-500">{percent(count, funnel.leads)}</span></span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-slate-100" aria-hidden>
                  <div className="h-full rounded-full bg-brand-600" style={{ width: `${funnel.leads ? (count / funnel.leads) * 100 : 0}%` }} />
                </div>
              </li>
            ))}
          </ol>
        </Section>

        <Section title="Where leads came from">
          <Table className={tight}>
            <TableHeader><TableRow><TableHead>Source</TableHead><TableHead className="text-right">Leads</TableHead><TableHead className="text-right">Enrolled</TableHead></TableRow></TableHeader>
            <TableBody>
              {report.sources.length === 0 && <TableRow><TableCell colSpan={3} className="py-6 text-slate-500">No new leads this month.</TableCell></TableRow>}
              {report.sources.map((s) => (
                <TableRow key={s.source}>
                  <TableCell>{sourceLabel(s.source)}</TableCell>
                  <TableCell className={number}>{s.leads}</TableCell>
                  <TableCell className={number}>{s.enrolled} <span className="text-slate-500">({percent(s.enrolled, s.leads)})</span></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>

        <Section title="Open leads" note="As of now">
          <ul className="divide-y divide-slate-100">
            {report.pipeline.map((p) => (
              <li key={p.status} className="flex justify-between px-4 py-2.5 text-sm">
                <span className="text-slate-700">{leadStatusLabel(p.status)}</span>
                <span className="font-semibold tabular-nums text-slate-900">{p.count}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section title="Last 6 months">
          <Table className={tight}>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                {['Leads', 'Demos', 'Quoted', 'Enrolled', 'Collected'].map((h) => <TableHead key={h} className="text-right">{h}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...report.trend].reverse().map((m) => (
                <TableRow key={m.month}>
                  <TableCell className="whitespace-nowrap">{monthLabel(m.month, 'short')}</TableCell>
                  <TableCell className={number}>{m.leads}</TableCell>
                  <TableCell className={number}>{m.demosDone}</TableCell>
                  <TableCell className={number}>{m.quoted}</TableCell>
                  <TableCell className={number}>{m.enrolled}</TableCell>
                  <TableCell className={number}>{aed(m.collected)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>

        <Section title={`Lost leads: ${report.lost.count}`} note={report.lost.byStatus.map((s) => `${leadStatusLabel(s.status)} ${s.count}`).join(', ')}>
          {report.lost.count === 0 && <p className="px-4 py-6 text-sm text-slate-500">None this month.</p>}
          <ul className="divide-y divide-slate-100">
            {report.lost.leads.map((l) => (
              <li key={l.leadId} className="px-4 py-2.5 text-sm">
                <Link href={`/leads/${l.leadId}`} className="font-medium text-brand-700 hover:underline">{l.name}</Link>
                <span className="text-slate-500"> {owner(l.ownerId)}</span>
                <p className="break-words text-slate-700">{l.reason}</p>
              </li>
            ))}
            {report.lost.count > report.lost.leads.length && <li className="px-4 py-2.5 text-sm text-slate-500">and {report.lost.count - report.lost.leads.length} more</li>}
          </ul>
        </Section>
      </div>
    </div>
  );
}
