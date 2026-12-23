'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { formatDate, formatMoney, hoursLabel } from '@/lib/finance/format';
import type { ClassWithoutBill } from '@/lib/finance/receivables';

import { noBillNeededAction } from '../actions';
import { Field, FormError, inputClass } from './FormBits';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Students who are taught although nobody made a bill for them. The amounts are a guide and are not part of what is owed. */
export function ClassesWithoutBill({ rows, canClear, canCreateBill }: { rows: ClassWithoutBill[]; canClear: boolean; canCreateBill: boolean }) {
  const [clearing, setClearing] = React.useState<ClassWithoutBill | null>(null);

  if (rows.length === 0) {
    return (
      <Card className="p-8 text-center">
        <h2 className="text-base font-medium text-slate-900">Every student with classes has a bill</h2>
        <p className="mt-2 text-sm text-slate-500">A student shows up here when a class is held and no bill was made.</p>
      </Card>
    );
  }

  return (
    <>
      <p className="max-w-3xl text-sm text-slate-600">
        These students already had classes, but no bill was made. Sales or the Mentor needs to send the quotation or make the bill. Estimates are only a guide and are not included in what is owed.
      </p>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-2.5">Student and parent</th>
              <th scope="col" className="px-4 py-2.5">Classes</th>
              <th scope="col" className="px-4 py-2.5">First class</th>
              <th scope="col" className="px-4 py-2.5">Quotation</th>
              <th scope="col" className="px-4 py-2.5 text-right">Estimate</th>
              <th scope="col" className="px-4 py-2.5">Who should act</th>
              <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const unverified = r.classes - r.verifiedClasses;
              return (
                <tr key={r.student.id} className="align-top">
                  <td className="px-4 py-3">
                    <Link href={`/finance/students/${r.student.id}`} className="font-medium text-brand-700 hover:underline">{r.student.name}</Link>
                    <span className="block text-xs text-slate-500">{r.student.businessId}{r.parentName && ` · Parent: ${r.parentName}`}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-900">
                    {count(r.classes, 'class', 'classes')}
                    <span className="block text-xs text-slate-500">
                      {hoursLabel(r.hours)} to bill{unverified > 0 && ` · ${unverified} not verified yet`}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                    {formatDate(r.firstClass)}
                    {r.lastClass !== r.firstClass && <span className="block text-xs text-slate-500">Latest {formatDate(r.lastClass)}</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {r.quotation ? (
                      <>
                        {r.quotation.number}
                        <span className="block text-xs text-slate-500">{r.quotation.sentToFinance ? 'Sent to Finance, no bill' : 'Not sent to Finance'}</span>
                      </>
                    ) : (
                      'None'
                    )}
                    {r.recorded && (
                      <Link href={`/finance/receivables/unbilled/${r.recorded.id}`} className="block text-xs text-brand-700 hover:underline">{r.recorded.businessId} recorded by hand</Link>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {r.estimate ? (
                      <>
                        <span className="tabular-nums text-slate-900">{formatMoney(r.estimate.amount, r.estimate.currency)}</span>
                        <span className="block text-xs text-slate-500">{r.estimate.source === 'QUOTATION' ? 'From the quotation' : 'From the price list'}</span>
                      </>
                    ) : (
                      <span className="text-slate-500">Price not agreed</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-900">
                    {r.responsible === 'SALES' ? `Sales${r.salesOwner ? `: ${r.salesOwner}` : ''}` : `Mentor${r.mentor ? `: ${r.mentor}` : ''}`}
                    {r.responsible === 'SALES' && r.mentor && <span className="block text-xs text-slate-500">Mentor: {r.mentor}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    {canCreateBill && (
                      <Link href={`/finance/money-in/new?student=${r.student.id}`} className="mr-2 inline-flex h-10 items-center rounded-md px-3 font-medium text-brand-700 hover:bg-slate-50">
                        Create bill
                      </Link>
                    )}
                    {canClear && (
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
            The {hoursLabel(row.hours)} taught so far will not be charged. Your name and reason are kept. If another class is held without a bill, the student comes back to this list.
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
