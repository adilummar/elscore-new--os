'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { TutorStatementDetail } from '@/lib/finance/tutor-payments';

import { adjustTutorStatementAction, noteTutorStatementAction, tutorStatementAction } from '../actions';
import { Field, FormError, inputClass, toCents } from './FormBits';

interface Can {
  prepare: boolean;
  review: boolean;
  /** False when the current user prepared the statement: someone else has to finalize it. */
  canFinalize: boolean;
}

export function TutorStatementActions({ statement, can }: { statement: TutorStatementDetail; can: Can }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<'adjust' | 'return' | 'cancel' | null>(null);
  const [busy, setBusy] = React.useState<'refresh' | 'finalize' | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const open = statement.status === 'PENDING_REVIEW' || statement.status === 'RETURNED';
  const blockedByRate = statement.lines.some((l) => l.issue === 'NO_RATE');

  async function direct(action: 'refresh' | 'finalize') {
    setBusy(action);
    setError(null);
    const result = await tutorStatementAction(statement.id, action);
    setBusy(null);
    if (!result.ok) return setError(result.error);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {can.prepare && open && <Button variant="outline" isLoading={busy === 'refresh'} onClick={() => direct('refresh')}>Refresh classes</Button>}
        {can.review && statement.status === 'PENDING_REVIEW' && (
          <>
            <Button isLoading={busy === 'finalize'} disabled={!can.canFinalize || blockedByRate} onClick={() => direct('finalize')}>Finalize</Button>
            <Button variant="outline" onClick={() => setDialog('adjust')}>Adjust</Button>
            <Button variant="outline" onClick={() => setDialog('return')}>Send back</Button>
          </>
        )}
        {can.review && statement.status === 'RETURNED' && <Button variant="outline" onClick={() => setDialog('adjust')}>Adjust</Button>}
        {can.review && statement.status !== 'CANCELLED' && <Button variant="ghost" onClick={() => setDialog('cancel')}>Cancel statement</Button>}
      </div>
      {statement.status === 'PENDING_REVIEW' && can.review && !can.canFinalize && <p className="text-sm text-slate-500">You prepared this one, so someone else needs to finalize it.</p>}
      {statement.status === 'PENDING_REVIEW' && can.review && blockedByRate && <p className="text-sm text-amber-700">Some classes have no rate. Ask Tutor HR to set it, then refresh.</p>}
      <FormError message={error} />

      {dialog === 'adjust' && <AdjustDialog statement={statement} onClose={() => setDialog(null)} />}
      {dialog === 'return' && (
        <NoteDialog
          title="Send back"
          description="Tutor HR or Finance can fix what is wrong, refresh the statement and send it again."
          label="What needs fixing?"
          confirm="Send back"
          onClose={() => setDialog(null)}
          onConfirm={(note) => noteTutorStatementAction(statement.id, 'return', note)}
        />
      )}
      {dialog === 'cancel' && (
        <NoteDialog
          title="Cancel this statement"
          description={
            statement.status === 'FINALIZED'
              ? 'Its expense is cancelled too, and its classes can be prepared again. This only works if nothing has been paid.'
              : 'Its classes go back to waiting so they can be prepared again.'
          }
          label="Reason"
          confirm="Cancel statement"
          danger
          onClose={() => setDialog(null)}
          onConfirm={(note) => noteTutorStatementAction(statement.id, 'cancel', note)}
        />
      )}
    </div>
  );
}

function NoteDialog({
  title,
  description,
  label,
  confirm,
  danger,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  label: string;
  confirm: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: (note: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const router = useRouter();
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!note.trim()) return setError('Add a short reason');
          setBusy(true);
          setError(null);
          const result = await onConfirm(note.trim());
          setBusy(false);
          if (!result.ok) return setError(result.error ?? 'Something went wrong. Try again.');
          onClose();
          router.refresh();
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <Field label={label}>
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </Field>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Back</Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} isLoading={busy}>{confirm}</Button>
        </div>
      </form>
    </Modal>
  );
}

function AdjustDialog({ statement, onClose }: { statement: TutorStatementDetail; onClose: () => void }) {
  const router = useRouter();
  const [amount, setAmount] = React.useState(Number(statement.adjustmentAmount) === 0 ? '' : statement.adjustmentAmount);
  const [note, setNote] = React.useState(statement.adjustmentNote ?? '');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  return (
    <Modal isOpen onClose={onClose}>
      <form
        className="space-y-4 p-1"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const cents = amount.trim() === '' ? 0 : toCents(amount);
          if (cents === null) return setError('Enter an amount like 25.00 or -10.00');
          if (cents !== 0 && !note.trim()) return setError('Say why you are adjusting it');
          setBusy(true);
          setError(null);
          const normalised = `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;
          const result = await adjustTutorStatementAction(statement.id, normalised, note.trim() || 'No adjustment');
          setBusy(false);
          if (!result.ok) return setError(result.error);
          onClose();
          router.refresh();
        }}
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Adjust the total</h2>
          <p className="mt-1 text-sm text-slate-500">Add a bonus with a plus amount or take something off with a minus. Leave it empty to remove an adjustment.</p>
        </div>
        <Field label={`Amount (${statement.currency})`}>
          <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25.00" autoFocus />
        </Field>
        <Field label="Reason">
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Attendance bonus" />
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
