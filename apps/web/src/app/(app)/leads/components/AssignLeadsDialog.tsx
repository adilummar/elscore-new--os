"use client";

import * as React from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { bulkAssignLeadsAction } from '../actions';
import { AssignTo, type AssignChoice, type SalesPerson } from './AssignTo';
import { plainError } from '@/lib/errors/plain-error';

const leadsText = (n: number) => `${n} lead${n === 1 ? '' : 's'}`;

/** Mounted only while open, so it always starts empty. */
export function AssignLeadsDialog({ leadIds, people, onClose, onDone }: { leadIds: string[]; people: SalesPerson[]; onClose: () => void; onDone: (message: string) => void }) {
  const [choice, setChoice] = React.useState<AssignChoice | null>(null);
  const [reason, setReason] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!choice) return;
    setSaving(true);
    setError(null);
    const res = await bulkAssignLeadsAction({ leadIds, ...choice, reason }).catch((e) => ({ ok: false as const, message: plainError(e, 'Could not assign the leads.') }));
    setSaving(false);
    if (!res.ok) return setError(res.message);
    const { assigned, unchanged, notFound } = res.data;
    onDone([
      `${leadsText(assigned)} assigned.`,
      unchanged > 0 && `${leadsText(unchanged)} already had that owner.`,
      notFound > 0 && `${leadsText(notFound)} archived or removed.`,
    ].filter(Boolean).join(' '));
  }

  return (
    <Modal isOpen onClose={() => !saving && onClose()}>
      <h2 className="mb-4 text-lg font-bold">Assign {leadsText(leadIds.length)}</h2>
      <form onSubmit={submit} className="space-y-4">
        {error && <div role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        <AssignTo value={choice} onChange={setChoice} people={people} />
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Reason (optional)</span>
          <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" isLoading={saving} blockedReason={!choice && 'Choose who gets the leads.'}>Assign</Button>
        </div>
      </form>
    </Modal>
  );
}
