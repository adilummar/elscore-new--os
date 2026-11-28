import * as React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { DEPARTMENT_LABELS, OUTCOME_LABELS, formatDate, formatMoney } from '@/lib/finance/format';

import { ReceivableActions } from '../../../components/ReceivableActions';
import { StatusPill } from '../../../components/ReceivableBits';

export default async function ReceivableDetailPage({ params }: { params: { kind: string; id: string } }) {
  const kind = params.kind.toUpperCase();
  if (kind !== 'BILLED' && kind !== 'UNBILLED') notFound();

  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  let detail;
  try {
    detail = await financeApi.receivable(kind, params.id);
  } catch {
    notFound();
  }
  const { item, log } = detail;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/finance/receivables" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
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
            {item.reason && <p className="text-sm text-slate-500">{item.reason}</p>}
          </div>
          <ReceivableActions item={item} can={{ assign: access.canAssign, contact: true, close: access.canRecordUnbilled }} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Owed" value={formatMoney(item.amountOwed, item.currency)} hint={item.totalAmount ? `of ${formatMoney(item.totalAmount, item.currency)}` : undefined} />
        <Tile
          label={item.kind === 'BILLED' ? 'Due' : 'Identified'}
          value={item.date ? formatDate(item.date) : '—'}
          hint={item.daysOverdue > 0 && item.kind === 'BILLED' ? `${item.daysOverdue} days late` : undefined}
        />
        <Tile
          label="Assigned to"
          value={item.assignedTo ? (item.assignedTo.name ?? (item.assignedTo.department ? DEPARTMENT_LABELS[item.assignedTo.department] : 'Someone')) : 'Nobody yet'}
          hint={item.nextFollowUpDate ? `Next follow-up ${formatDate(item.nextFollowUpDate)}` : undefined}
        />
      </div>

      {item.kind === 'BILLED' && (
        <p className="text-sm text-slate-500">
          Payments go through the bill. <Link href={`/finance/money-in/bills/${item.id}`} className="font-medium text-brand-700 hover:underline">Open {item.reference}</Link> to see its payments or submit a new one.
        </p>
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

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
