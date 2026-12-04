'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { RunState } from '@/lib/finance/payroll';

import { payrollRunAction, payrollRunNoteAction } from '../actions';
import { Field, FormError, inputClass } from './FormBits';

export function PayrollRunActions({
  runId,
  status,
  can,
}: {
  runId: string;
  status: RunState;
  can: { prepare: boolean; finalize: boolean; canFinalizeThisRun: boolean };
}) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<'return' | 'cancel' | null>(null);
  const [busy, setBusy] = React.useState<'finalize' | 'submit' | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function direct(action: 'finalize' | 'submit') {
    setBusy(action);
    setError(null);
    const result = await payrollRunAction(runId, action);
    setBusy(null);
    if (!result.ok) return setError(result.error);
    router.refresh();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {can.finalize && status === 'PENDING_REVIEW' && (
          <>
            <Button isLoading={busy === 'finalize'} disabled={!can.canFinalizeThisRun} onClick={() => direct('finalize')}>Finalize payroll</Button>
            <Button variant="outline" onClick={() => setDialog('return')}>Send back</Button>
          </>
        )}
        {can.prepare && (status === 'PREPARING' || status === 'RETURNED') && (
          <Button isLoading={busy === 'submit'} onClick={() => direct('submit')}>{status === 'RETURNED' ? 'Send for review again' : 'Send to Finance for review'}</Button>
        )}
        {can.finalize && status !== 'CANCELLED' && <Button variant="ghost" onClick={() => setDialog('cancel')}>Cancel run</Button>}
      </div>
      {can.finalize && status === 'PENDING_REVIEW' && !can.canFinalizeThisRun && <p className="text-sm text-slate-500">You prepared this run, so someone else needs to finalize it.</p>}
      <FormError message={error} />
      {dialog && (
        <NoteDialog
          title={dialog === 'return' ? 'Send back for changes' : 'Cancel this pay run'}
          description={
            dialog === 'return'
              ? 'The preparer can fix the entries and send it for review again.'
              : status === 'FINALIZED'
                ? 'Its salary expenses are cancelled and any advance recovery is given back. This only works while nothing has been paid.'
                : 'The month can be prepared again afterwards.'
          }
          label={dialog === 'return' ? 'What needs fixing?' : 'Reason'}
          confirm={dialog === 'return' ? 'Send back' : 'Cancel run'}
          danger={dialog === 'cancel'}
          onClose={() => setDialog(null)}
          onConfirm={(note) => payrollRunNoteAction(runId, dialog, note)}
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
