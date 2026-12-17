"use client";

import * as React from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { mentoringApi } from '../mentoring-client';
import { FOCUS, MUTED, PANEL, PageHeader, StatusChip, TABLE, TABLE_WRAP, TD, TH, THEAD, TR } from '../mentoring-ui';
import { BalanceList, BalanceRow, balanceAdvice, balanceHeadline, balanceStatus, waitingText } from '../paid-balance-view';

/** The students whose payment needs a call to the parent, most urgent first. The Head also switches the stop on or off here. */
export function PaymentsClient() {
  const [data, setData] = React.useState<BalanceList | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(async () => {
    try {
      setData(await mentoringApi('/mentoring/payment-balances'));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The payments could not be loaded.');
    }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader title="Payments" subtitle="Students whose paid classes are running out or used up. Ask their parents for the next payment." />
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{error} <button type="button" className="underline" onClick={() => void load()}>Try again</button></p>}
      {!data && !error && <p className="text-sm text-slate-700" aria-live="polite">Loading the payments</p>}
      {data && (
        <>
          <StopSwitch data={data} onChange={async (enabled) => { await mentoringApi('/mentoring/payment-balances/stop', 'PUT', { enabled }); await load(); }} />
          <BalanceTable data={data} />
        </>
      )}
    </div>
  );
}

const names = (rows: BalanceRow[]) => rows.map((r) => r.studentName).join(', ');

/** Whether classes stop after the extra ones. Before switching it on, it names every student whose classes would stop. */
export function StopSwitch({ data, onChange }: { data: BalanceList; onChange: (enabled: boolean) => Promise<void> }) {
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const affected = data.rows.filter((r) => r.state === 'STOPPED');
  const change = async (enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await onChange(enabled);
      setAsking(false);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The change could not be saved.');
    }
    setBusy(false);
  };
  return (
    <section aria-label="Stopping classes" className={`${PANEL} space-y-3 p-4`} data-testid="stop-switch">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-base font-semibold text-slate-900">Stop classes after 3 extra: {data.stopEnabled ? 'on' : 'off'}</h2>
          <p className={`text-sm ${MUTED}`}>{data.stopEnabled
            ? 'After the paid classes and 3 extra ones, classes leave the timetable until Finance confirms a payment.'
            : 'Mentors are told about low and pending payments, but no class is stopped.'}</p>
        </div>
        {data.canConfigure && !asking && (data.stopEnabled
          ? <Button type="button" variant="outline" isLoading={busy} onClick={() => void change(false)}>Switch off</Button>
          : <Button type="button" variant="outline" onClick={() => setAsking(true)}>Switch on</Button>)}
      </div>
      {asking && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          <p className="font-semibold">{affected.length === 0 ? 'No student would be stopped now.' : `Classes would stop now for ${affected.length} ${affected.length === 1 ? 'student' : 'students'}:`}</p>
          {affected.length > 0 && <p className="mt-1">{names(affected)}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" isLoading={busy} onClick={() => void change(true)}>Switch on</Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm font-medium text-red-800">{error}</p>}
    </section>
  );
}

export function BalanceTable({ data }: { data: BalanceList }) {
  if (data.rows.length === 0) return <p className={`${PANEL} px-4 py-3 text-sm text-slate-800`}>{data.checked === 0 ? 'There are no active students yet.' : `All ${data.checked} active students have enough paid classes.`}</p>;
  const showMentor = new Set(data.rows.map((r) => r.mentorName)).size > 1;
  return (
    <div className={TABLE_WRAP}>
      <table className={TABLE}>
        <caption className="sr-only">Students whose payment needs attention</caption>
        <thead className={THEAD}><tr><th scope="col" className={TH}>Student</th><th scope="col" className={TH}>Status</th><th scope="col" className={TH}>Paid classes</th>{showMentor && <th scope="col" className={TH}>Mentor</th>}</tr></thead>
        <tbody>
          {data.rows.map((r) => {
            const s = balanceStatus(r);
            const more = [balanceAdvice(r), waitingText(r) && `${waitingText(r)}.`].filter(Boolean).join(' ');
            return (
              <tr key={r.activationId} className={TR} data-testid="balance-row">
                <td className={TD}><Link href={`/mentoring/students/${r.activationId}?tab=payment`} className={`rounded font-medium text-brand-700 hover:underline ${FOCUS}`}>{r.studentName}</Link>{r.studentCode && <span className={`block text-xs ${MUTED}`}>{r.studentCode}</span>}</td>
                <td className={TD}><StatusChip tone={s.tone}>{s.label}</StatusChip></td>
                <td className={`${TD} min-w-[16rem]`}><span className="text-slate-900">{balanceHeadline(r)}</span>{more && <span className={`block text-xs ${MUTED}`}>{more}</span>}</td>
                {showMentor && <td className={`${TD} text-slate-800`}>{r.mentorName ?? 'n/a'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
