"use client";

import * as React from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { usePermissions } from '@/components/providers/AuthProvider';
import { newChildDemo, type NewChildDemo } from '@/lib/demo/booking-rules';
import { skipDemoAction } from '../../actions';

const TEXT: Record<NewChildDemo, string> = {
  NEEDED: 'New child of an enrolled family. A demo is needed before this child can be enrolled.',
  BOOKED: 'New child of an enrolled family. The demo is booked. Once it is completed and the payment is verified, this child is enrolled.',
  COMPLETED: 'New child of an enrolled family. The demo is completed. This child is enrolled when Finance verifies the payment.',
  SKIPPED: 'New child of an enrolled family. The demo is skipped. This child is enrolled when Finance verifies the payment.',
};

/** Shows where a second child stands, because the lead already says Enrolled for the first one. */
export function NewChildDemoNote({ lead, student, onDone }: { lead: any; student: any; onDone: (message: string) => void }) {
  const { hasPermission } = usePermissions();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const state = newChildDemo(lead, student);
  if (!state) return null;
  // The same people who may reassign a lead: the Sales Head and the CEO. The API checks it too.
  const canSkip = hasPermission('lead.reassign') && (state === 'NEEDED' || state === 'BOOKED');
  const name = [student.firstName, student.lastName].filter(Boolean).join(' ');

  const close = () => {
    if (busy) return;
    setOpen(false);
    setReason('');
    setError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError('Say why no demo is needed.');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await skipDemoAction(student.id, reason.trim(), lead.id);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setOpen(false);
    onDone(res.data.enrolled ? `Demo skipped. ${name} is enrolled and with Mentoring.` : `Demo skipped for ${name}.`);
  };

  return (
    <div className="flex flex-col gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="text-sm text-slate-700">
        <p>{TEXT[state]}</p>
        {state === 'SKIPPED' && student.demoSkippedReason && <p className="mt-1 text-slate-600">Reason: {student.demoSkippedReason}</p>}
      </div>
      {canSkip && (
        <Button size="sm" variant="outline" className="shrink-0 self-start sm:self-auto" onClick={() => setOpen(true)}>Skip demo</Button>
      )}
      <Modal isOpen={open} onClose={close} size="md">
        <form onSubmit={submit} noValidate>
          <h2 className="pr-8 text-lg font-semibold text-slate-900">Skip the demo for {name}</h2>
          <p className="mt-1 text-sm text-slate-600">
            This child can then be enrolled without a demo. If Finance already verified the payment, that happens now. Your name and reason are kept, and this cannot be undone.
          </p>
          <label htmlFor="skip-demo-reason" className="mt-4 block text-sm font-medium text-slate-800">Reason</label>
          <textarea
            id="skip-demo-reason"
            rows={3}
            maxLength={500}
            value={reason}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
          {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close} disabled={busy}>Cancel</Button>
            <Button type="submit" isLoading={busy}>Skip demo</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
