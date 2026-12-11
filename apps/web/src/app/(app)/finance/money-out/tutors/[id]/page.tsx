import * as React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { LINE_ISSUE_LABELS, formatDate, formatMoney, formatPeriod } from '@/lib/finance/format';
import type { StatementLine } from '@/lib/finance/tutor-payments';
import { cn } from '@/lib/utils';

import { TutorStatementActions } from '../../../components/TutorStatementActions';
import { TutorStatusChip } from '../../../components/TutorBits';
import { BUSINESS_TIMEZONE } from '@/lib/time';

export default async function TutorStatementPage({ params }: { params: { id: string } }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  let s;
  try {
    s = await financeApi.tutorStatement(params.id);
  } catch {
    notFound();
  }

  const eligible = s.lines.filter((l) => l.issue === 'NONE');
  const flagged = s.lines.filter((l) => l.issue !== 'NONE');

  return (
    <div className="space-y-8">
      <div>
        <Link href="/finance/money-out/tutors" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Tutor payments
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold text-slate-900">{s.tutorName}</h1>
              <TutorStatusChip statement={s} />
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {[s.tutorCode, s.tutorDepartment, formatPeriod(s.period), s.businessId].filter(Boolean).join(' · ')} · prepared by {s.preparedByName ?? 'someone'}
            </p>
          </div>
          <TutorStatementActions
            statement={s}
            can={{ prepare: access.canPrepareTutorPayments, review: access.canReviewTutorPayments, canFinalize: s.preparedBy !== user?.id }}
          />
        </div>
      </div>

      {s.status === 'RETURNED' && s.reviewNote && <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Sent back: {s.reviewNote}</p>}
      {s.status === 'CANCELLED' && s.cancelReason && <p role="status" className="rounded-md bg-slate-50 px-4 py-3 text-sm text-slate-700">Cancelled: {s.cancelReason}</p>}
      {s.status === 'FINALIZED' && s.expense && (
        <p role="status" className="rounded-md border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-slate-800">
          Finalized{s.finalizedByName ? ` by ${s.finalizedByName}` : ''}. {s.expense.paymentStatus === 'PAID' ? `It has been paid${s.expense.paidFrom ? ` from ${s.expense.paidFrom}` : ''}.` : s.expense.requiresApproval ? 'A manager has to approve it before it can be paid.' : `${formatMoney(s.expense.remaining, s.currency)} is still to pay.`}{' '}
          <Link href={`/finance/money-out/${s.expense.id}`} className="font-medium text-brand-700 hover:underline">Open {s.expense.businessId} to pay it</Link>
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-4">
        <Tile label="Eligible hours" value={`${Number(s.eligibleHours)}h`} />
        <Tile label="From classes" value={formatMoney(s.eligibleAmount, s.currency)} />
        <Tile label="Adjustment" value={formatMoney(s.adjustmentAmount, s.currency)} hint={s.adjustmentNote ?? undefined} />
        <Tile label="To pay" value={formatMoney(s.totalAmount, s.currency)} strong />
      </div>

      {flagged.length > 0 && (
        <section aria-label="Needs attention" className="space-y-3">
          <h2 className="text-base font-medium text-slate-900">Not included ({flagged.length})</h2>
          <LinesTable lines={flagged} currency={s.currency} />
        </section>
      )}

      <section aria-label="Classes" className="space-y-3">
        <h2 className="text-base font-medium text-slate-900">Classes paid ({eligible.length})</h2>
        {eligible.length === 0 ? <p className="text-sm text-slate-500">No eligible classes.</p> : <LinesTable lines={eligible} currency={s.currency} />}
      </section>
    </div>
  );
}

const timeFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: BUSINESS_TIMEZONE });
const when = (value: string | null) => (value ? timeFormat.format(new Date(value)) : null);

function LinesTable({ lines, currency }: { lines: StatementLine[]; currency: 'AED' | 'INR' }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
      <table className="w-full min-w-[900px] text-sm">
        <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-2.5">Class</th>
            <th scope="col" className="px-4 py-2.5">Student</th>
            <th scope="col" className="px-4 py-2.5">Subject and grade</th>
            <th scope="col" className="px-4 py-2.5">Updated and verified</th>
            <th scope="col" className="px-4 py-2.5 text-right">Hours</th>
            <th scope="col" className="px-4 py-2.5 text-right">Rate</th>
            <th scope="col" className="px-4 py-2.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lines.map((l) => (
            <tr key={l.id} className="align-top">
              <td className="px-4 py-2.5">
                <span className="block text-slate-900">{formatDate(l.classDate)}</span>
                <span className="block text-xs tabular-nums text-slate-500">{l.classNumber}</span>
                {l.issue !== 'NONE' && (
                  <span className="mt-1 inline-flex whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
                    Not eligible: {LINE_ISSUE_LABELS[l.issue]}
                  </span>
                )}
              </td>
              <td className="px-4 py-2.5 text-slate-700">
                {l.students.length === 0 ? (
                  <span className="text-slate-500">No student recorded</span>
                ) : (
                  l.students.map((st) => (
                    <span key={st.businessId} className="block">
                      {st.name}
                      <span className="ml-1 text-xs tabular-nums text-slate-500">{st.businessId}</span>
                    </span>
                  ))
                )}
              </td>
              <td className="px-4 py-2.5 text-slate-700">
                {l.subject ?? <span className="text-slate-500">No subject</span>}
                <span className="block text-xs text-slate-500">{l.grade ?? 'No grade'}</span>
              </td>
              <td className="px-4 py-2.5 text-xs text-slate-600">
                <span className="block">Updated {when(l.updatedAt) ?? 'not yet'}</span>
                <span className="block">
                  {l.verifiedAt ? `Verified ${when(l.verifiedAt)}${l.verifiedByName ? ` by ${l.verifiedByName}` : ''}` : 'Not verified'}
                </span>
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{Number(l.hours)}</td>
              <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-600">{l.rate ? formatMoney(l.rate, currency) : 'No rate'}</td>
              <td className={cn('whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums', l.issue === 'NONE' ? 'text-slate-900' : 'text-slate-500 line-through')}>{formatMoney(l.amount, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Tile({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className={cn('rounded-lg border bg-surface p-4', strong ? 'border-brand-300' : 'border-slate-200')}>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
