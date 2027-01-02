'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatDate, formatMoney, hoursLabel } from '@/lib/finance/format';
import type { ClassWithoutBill } from '@/lib/finance/receivables';

import { noBillNeededAction } from '../actions';
import { Field, FormError, inputClass } from './FormBits';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const SOURCE = { BILL: 'From the last bill', QUOTATION: 'From the quotation', PRICE_LIST: 'From the price list' } as const;

/** Students who are taught without a bill, or beyond the hours billed. The amounts are a guide and are not part of what is owed. */
export function ClassesWithoutBill({ rows, canCreateBill, canOpenAccount }: { rows: ClassWithoutBill[]; canCreateBill: boolean; canOpenAccount: boolean }) {
  const [clearing, setClearing] = React.useState<ClassWithoutBill | null>(null);

  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-2.5">Student and parent</th>
              <th scope="col" className="px-4 py-2.5 text-right">Not billed</th>
              <th scope="col" className="px-4 py-2.5">Bill</th>
              <th scope="col" className="px-4 py-2.5">Classes</th>
              <th scope="col" className="px-4 py-2.5">Sales and Mentor</th>
              <th scope="col" className="px-4 py-2.5 text-right">Estimate</th>
              <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const unverified = r.classes - r.verifiedClasses;
              return (
                <tr key={r.student.id} className="align-top">
                  <td className="px-4 py-3">
                    <Link href={canOpenAccount ? `/finance/students/${r.student.id}` : `/leads/${r.leadId}`} className="font-medium text-brand-700 hover:underline">{r.student.name}</Link>
                    <span className="block text-xs text-slate-500">{r.student.businessId}{r.parentName && ` · Parent: ${r.parentName}`}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">{hoursLabel(r.hours)}</td>
                  <td className="px-4 py-3">
                    {r.why === 'OVER_BILL' ? (
                      <span className="text-slate-900">
                        {Number(r.billedHours) > 0 ? `${hoursLabel(r.billedHours ?? 0)} billed` : 'No hours on the bill'}
                        <span className="block text-xs text-slate-500">{hoursLabel(r.takenHours ?? 0)} taken</span>
                      </span>
                    ) : (
                      <span className="text-slate-900">
                        No bill
                        <span className="block text-xs text-slate-500">{r.quotation ? `${r.quotation.number}, ${r.quotation.sentToFinance ? 'sent to Finance' : 'not sent to Finance'}` : 'No quotation'}</span>
                      </span>
                    )}
                    {r.recorded && (
                      <Link href={`/finance/receivables/unbilled/${r.recorded.id}`} className="block text-xs text-brand-700 hover:underline">{r.recorded.businessId} added by hand</Link>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-900">
                    {count(r.classes, 'class', 'classes')}
                    <span className="block text-xs text-slate-500">{formatDate(r.firstClass)}{r.lastClass !== r.firstClass && ` to ${formatDate(r.lastClass)}`}</span>
                    {unverified > 0 && <span className="block text-xs text-amber-800">{unverified} not verified yet</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-900">
                    {r.salesOwner ?? <span className="text-slate-500">No Sales person</span>}
                    <span className="block text-xs text-slate-500">{r.mentor ? `Mentor: ${r.mentor}` : 'No Mentor'}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {r.estimate ? (
                      <>
                        <span className="tabular-nums text-slate-900">{formatMoney(r.estimate.amount, r.estimate.currency)}</span>
                        <span className="block text-xs text-slate-500">{SOURCE[r.estimate.source]}</span>
                      </>
                    ) : (
                      <span className="text-slate-500">Price not agreed</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    {canCreateBill && (
                      <Link href={`/finance/money-in/new?student=${r.student.id}${r.why === 'OVER_BILL' ? `&type=ADDITIONAL_HOURS&hours=${Number(r.hours)}` : ''}`} className="mr-2 inline-flex h-10 items-center rounded-md px-3 font-medium text-brand-700 hover:bg-slate-50">
                        Create bill
                      </Link>
                    )}
                    {r.canClear && (
                      <Button size="sm" variant="outline" onClick={() => setClearing(r)} aria-label={`No bill needed for ${r.student.name}`}>No bill needed</Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {clearing && <NoBillNeededDialog row={clearing} onClose={() => setClearing(null)} />}
    </>
  );
}

function NoBillNeededDialog({ row, onClose }: { row: ClassWithoutBill; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return setError('Say why no bill is needed');
    setBusy(true);
    setError(null);
    const result = await noBillNeededAction(row.student.id, reason.trim());
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onClose();
    router.refresh();
  }

  return (
    <Modal isOpen onClose={busy ? () => undefined : onClose}>
      <form onSubmit={submit} className="space-y-4 p-1" noValidate>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">No bill needed for {row.student.name}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {hoursLabel(row.hours)} will not be charged.
          </p>
        </div>
        <Field label="Reason">
          <input className={inputClass} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Paid before this system was used" autoFocus />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" isLoading={busy}>Confirm</Button>
        </div>
      </form>
    </Modal>
  );
}
