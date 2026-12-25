'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { OUTCOME_LABELS, formatMoney } from '@/lib/finance/format';
import type { Assignee, ContactOutcome, ReceivableDetail, ReceivableItem } from '@/lib/finance/receivables';

import { assignReceivableAction, closeUnbilledAction, recordContactAction, searchAssigneesAction } from '../actions';
import { Field, FormError, inputClass, todayISO } from './FormBits';

export function ReceivableActions({ item, bills, can }: { item: ReceivableItem; bills: ReceivableDetail['bills']; can: { assign: boolean; contact: boolean; close: boolean } }) {
  const [dialog, setDialog] = React.useState<'assign' | 'contact' | 'close' | null>(null);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {can.contact && <Button onClick={() => setDialog('contact')}>Log a contact</Button>}
        {can.assign && <Button variant="outline" onClick={() => setDialog('assign')}>{item.assignedTo ? 'Reassign' : 'Assign'}</Button>}
        {can.close && item.kind === 'UNBILLED' && <Button variant="ghost" onClick={() => setDialog('close')}>Close this amount</Button>}
      </div>
      {dialog === 'contact' && <ContactDialog item={item} onClose={() => setDialog(null)} />}
      {dialog === 'assign' && <AssignDialog item={item} onClose={() => setDialog(null)} />}
      {dialog === 'close' && <CloseDialog item={item} bills={bills} onClose={() => setDialog(null)} />}
    </>
  );
}

function useAction(onClose: () => void) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true);
    setError(null);
    const result = await fn();
    setBusy(false);
    if (!result.ok) return setError(result.error ?? 'Something went wrong. Try again.');
    onClose();
    router.refresh();
  };
  return { busy, error, setError, run };
}

function ContactDialog({ item, onClose }: { item: ReceivableItem; onClose: () => void }) {
  const { busy, error, run } = useAction(onClose);
  const [outcome, setOutcome] = React.useState<ContactOutcome>('PROMISED_TO_PAY');
  const [notes, setNotes] = React.useState('');
  const [next, setNext] = React.useState('');

  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => recordContactAction(item.kind, item.id, { outcome, notes: notes.trim() || undefined, nextFollowUpDate: next || undefined }));
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Log a contact</h2>
          <p className="mt-1 text-sm text-slate-500">{item.student.name} owes {formatMoney(item.amountOwed, item.currency)}.</p>
        </div>
        <Field label="How did it go?">
          <select className={inputClass} value={outcome} onChange={(e) => setOutcome(e.target.value as ContactOutcome)} autoFocus>
            {Object.entries(OUTCOME_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Notes" hint="Optional">
          <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Field label="Follow up again on" hint="Optional">
          <input type="date" className={inputClass} value={next} min={todayISO()} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function AssignDialog({ item, onClose }: { item: ReceivableItem; onClose: () => void }) {
  const { busy, error, setError, run } = useAction(onClose);
  const [query, setQuery] = React.useState('');
  const [people, setPeople] = React.useState<Assignee[]>([]);
  const [person, setPerson] = React.useState<Assignee | null>(null);
  const [department, setDepartment] = React.useState<'' | 'SALES' | 'ACADEMICS'>('');
  const [note, setNote] = React.useState('');

  React.useEffect(() => {
    if (person) return;
    let current = true;
    const t = setTimeout(async () => {
      const res = await searchAssigneesAction(query.trim());
      if (current) setPeople(res.ok ? res.data : []);
    }, 200);
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [query, person]);

  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!person && !department) return setError('Choose a person, a department, or both');
          void run(() => assignReceivableAction(item.kind, item.id, { userId: person?.id, department: department || undefined, note: note.trim() || undefined }));
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Who should follow this up?</h2>
          <p className="mt-1 text-sm text-slate-500">They get a notification. A department request goes to its head, who can pick someone.</p>
        </div>

        {person ? (
          <div className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-sm">
            <span className="font-medium text-slate-900">{person.name}</span>
            <button type="button" className="text-slate-500 hover:text-slate-700" onClick={() => { setPerson(null); setQuery(''); }}>Change</button>
          </div>
        ) : (
          <Field label="Person">
            <input className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Start typing a name" autoComplete="off" autoFocus />
          </Field>
        )}
        {!person && people.length > 0 && (
          <ul className="max-h-48 divide-y divide-slate-100 overflow-auto rounded-md border border-slate-200">
            {people.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setPerson(p)} className="flex w-full flex-col px-3 py-2 text-left hover:bg-slate-50">
                  <span className="text-sm font-medium text-slate-900">{p.name}</span>
                  <span className="text-xs text-slate-500">{p.email}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <Field label="Department" hint="Optional">
          <select className={inputClass} value={department} onChange={(e) => setDepartment(e.target.value as typeof department)}>
            <option value="">None</option>
            <option value="SALES">Sales</option>
            <option value="ACADEMICS">Academics</option>
          </select>
        </Field>
        <Field label="Note" hint="Optional">
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Please call the parent this week" />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy}>Assign</Button>
        </div>
      </form>
    </Modal>
  );
}

function CloseDialog({ item, bills, onClose }: { item: ReceivableItem; bills: ReceivableDetail['bills']; onClose: () => void }) {
  const [billId, setBillId] = React.useState('');
  const bill = bills.find((b) => b.id === billId);
  const { busy, error, setError, run } = useAction(onClose);
  const [reason, setReason] = React.useState('');
  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!bill && !reason.trim()) return setError('Say why this is being closed');
          void run(() => closeUnbilledAction(item.id, reason.trim() || `Billed in ${bill?.businessId}`, bill?.id));
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Close {item.reference}</h2>
          <p className="mt-1 text-sm text-slate-500">Use this when the amount was billed, written off or recorded by mistake. It leaves the list and stays on record.</p>
        </div>
        {bills.length > 0 && (
          <Field label="Which bill includes it?">
            <select className={inputClass} value={billId} onChange={(e) => setBillId(e.target.value)}>
              <option value="">No bill: written off or a mistake</option>
              {bills.map((b) => <option key={b.id} value={b.id}>{[b.businessId, b.productName, formatMoney(b.total, item.currency)].filter(Boolean).join(' · ')}</option>)}
            </select>
          </Field>
        )}
        <Field label="Reason" hint={bill ? 'Optional' : undefined}>
          <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={bill ? `Billed in ${bill.businessId}` : 'Agreed not to charge it'} />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Back</Button>
          <Button type="submit" isLoading={busy}>Close amount</Button>
        </div>
      </form>
    </Modal>
  );
}
