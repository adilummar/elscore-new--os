import * as React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { DEPARTMENT_LABELS, OUTCOME_LABELS, formatDate, formatMonth, formatMoney } from '@/lib/finance/format';
import { followUpLabel } from '@/lib/finance/receivables';

import { ReceivableActions } from '../../../components/ReceivableActions';
import { StatusPill, hoursText } from '../../../components/ReceivableBits';
import { missingPage } from '@/lib/errors/refused';

export default async function ReceivableDetailPage({ params }: { params: { kind: string; id: string } }) {
  const kind = params.kind.toUpperCase();
  if (kind !== 'BILLED' && kind !== 'UNBILLED') notFound();

  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  let detail;
  try {
    detail = await financeApi.receivable(kind, params.id);
  } catch (e) {
    missingPage(e);
  }
  const { item, log, bills } = detail;

  return (
    <div className="space-y-8">
      <div>
        <Link href={item.kind === 'UNBILLED' ? '/finance/receivables?kind=NOT_BILLED' : '/finance/receivables'} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Receivables
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold text-slate-900">{item.student.name}</h1>
              <StatusPill item={item} />
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {item.reference}
              {item.parentName && ` · Parent: ${item.parentName}`}
              {item.department && ` · ${DEPARTMENT_LABELS[item.department]}`}
            </p>
            {item.kind === 'UNBILLED' && item.reason && <p className="text-sm text-slate-500">{item.reason}</p>}
          </div>
          <ReceivableActions item={item} bills={bills} can={{ assign: access.canAssign, contact: true, close: access.canRecordUnbilled }} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          label="Owed"
          value={formatMoney(item.amountOwed, item.currency)}
          hint={item.totalAmount ? `Collected ${formatMoney(item.collected ?? '0', item.currency)} of ${formatMoney(item.totalAmount, item.currency)}` : undefined}
        />
        <Tile
          label={item.kind === 'BILLED' ? 'Due' : 'Identified'}
          value={item.date ? formatDate(item.date) : '—'}
          hint={item.daysOverdue > 0 && item.kind === 'BILLED' ? `${item.daysOverdue} day${item.daysOverdue === 1 ? '' : 's'} late` : undefined}
          tone={item.daysOverdue > 0 && item.kind === 'BILLED' ? 'warn' : 'plain'}
        />
        <Tile
          label="Follow-up status"
          value={followUpLabel(item.followUpStatus, OUTCOME_LABELS)}
          hint={item.lastContact ? `Last contact ${formatDate(item.lastContact.at)}` : 'Nobody has been in touch yet'}
        />
        <Tile
          label="Assigned to"
          value={item.assignedTo ? (item.assignedTo.name ?? (item.assignedTo.department ? DEPARTMENT_LABELS[item.assignedTo.department] : 'Someone')) : 'Nobody yet'}
          hint={item.nextFollowUpDate ? `Next follow-up ${formatDate(item.nextFollowUpDate)}` : 'No follow-up date set'}
        />
      </div>

      {item.kind === 'BILLED' && (
        <section aria-labelledby="rcv-bill" className="space-y-3 rounded-lg border border-slate-200 bg-surface p-4">
          <h2 id="rcv-bill" className="text-xs font-medium uppercase tracking-wide text-slate-500">Bill</h2>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Row label="Bill number">
              <Link href={`/finance/money-in/bills/${item.id}`} className="font-medium text-brand-700 hover:underline">{item.reference}</Link>
            </Row>
            <Row label="Bill date">{item.billDate ? formatDate(item.billDate) : '—'}</Row>
            {item.hours && <Row label="Hours">{hoursText(item.hours)}</Row>}
            <Row label="Billing month">{item.billingMonth ? formatMonth(item.billingMonth) : 'Not set'}</Row>
            {item.quotationNumber && <Row label="Quotation">{item.quotationNumber}</Row>}
            {item.waiting && <Row label="Waiting for Finance">{formatMoney(item.waiting, item.currency)}</Row>}
            <Row label="Product">{item.reason ?? 'Not set'}</Row>
          </dl>
        </section>
      )}

      <section aria-label="History" className="space-y-3">
        <h2 className="text-base font-medium text-slate-900">History</h2>
        {log.length === 0 ? (
          <p className="text-sm text-slate-500">No follow-ups yet.</p>
        ) : (
          <ul className="space-y-2">
            {log.map((l) => (
              <li key={l.id} className="rounded-lg border border-slate-200 bg-surface px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900">
                    {l.type === 'CONTACT'
                      ? OUTCOME_LABELS[l.outcome ?? 'OTHER']
                      : `Assigned to ${l.assignedTo ?? (l.assignedDepartment ? DEPARTMENT_LABELS[l.assignedDepartment] : 'someone')}`}
                  </p>
                  <p className="text-xs text-slate-500">{formatDate(l.at)}{l.by && ` · ${l.by}`}</p>
                </div>
                {l.notes && <p className="mt-1 text-sm text-slate-600">{l.notes}</p>}
                {l.nextFollowUpDate && <p className="mt-1 text-xs text-slate-500">Follow up again on {formatDate(l.nextFollowUpDate)}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Tile({ label, value, hint, tone = 'plain' }: { label: string; value: string; hint?: string; tone?: 'plain' | 'warn' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint && <p className={tone === 'warn' ? 'mt-0.5 text-xs font-medium text-red-700' : 'mt-0.5 text-xs text-slate-500'}>{hint}</p>}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{children}</dd>
    </div>
  );
}
