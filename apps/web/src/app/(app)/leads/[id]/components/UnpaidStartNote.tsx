"use client";

import * as React from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { usePermissions } from '@/components/providers/AuthProvider';
import { canEnrolBeforePayment, unpaidStartText, type UnpaidStart } from '@/lib/leads/unpaid-start';
import { enrolBeforePaymentAction, getMentoringHandoverAction } from '../../actions';
import { plainError } from '@/lib/errors/plain-error';

/**
 * On the child: the button to enrol before any payment, and afterwards how much of the 3 hours is used or why classes
 * are paused (owner decision 2026-12-30). Gone once Finance has verified a payment.
 */
export function UnpaidStartNote({ lead, student, isSales, onDone }: { lead: any; student: any; isSales: boolean; onDone: (message: string) => void }) {
  const { hasPermission } = usePermissions();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [start, setStart] = React.useState<UnpaidStart | null>(null);
  const marked = Boolean(student.enrollmentHandover?.enrolledUnpaidAt);

  React.useEffect(() => {
    if (!marked) return;
    let live = true;
    getMentoringHandoverAction(lead.id)
      .then((res) => {
        const rows: any[] = Array.isArray(res) ? res : (res?.data ?? []);
        if (live) setStart(rows.find((r) => r.studentId === student.id)?.handover?.activation?.unpaidStart ?? null);
      })
      .catch(() => undefined); // The card works without it, and the Timeline tab shows the error.
    return () => { live = false; };
  }, [marked, lead, student.id]);

  if (marked) {
    if (!start) return null;
    const t = unpaidStartText(start);
    return (
      <div data-testid="unpaid-start" className={`rounded-md border p-3 text-sm ${t.paused ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
        <p className="font-semibold">{t.title}</p>
        <p className="mt-0.5">{t.detail}</p>
      </div>
    );
  }

  if (!isSales || !hasPermission('lead.status.change') || !canEnrolBeforePayment(lead, student)) return null;
  const name = [student.firstName, student.lastName].filter(Boolean).join(' ');

  const submit = async () => {
    setBusy(true);
    setError(null);
    const res = await enrolBeforePaymentAction(student.id, lead.id).catch((e) => ({ ok: false as const, error: plainError(e, 'Could not enrol this student.') }));
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setOpen(false);
    onDone(`${name} is enrolled and with Mentoring. Payment is still pending.`);
  };

  return (
    <div className="flex flex-col gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-slate-700">Demo done, payment not verified yet. Classes can start now, for 3 hours.</p>
      <Button size="sm" variant="outline" className="shrink-0 self-start sm:self-auto" onClick={() => setOpen(true)}>Enrol before payment</Button>
      <Modal isOpen={open} onClose={() => { if (!busy) { setOpen(false); setError(null); } }} size="md">
        <h2 className="pr-8 text-lg font-semibold text-slate-900">Enrol {name} before payment</h2>
        <p className="mt-1 text-sm text-slate-600">
          {name} goes to Mentoring now. After 3 hours of classes, they pause until Finance verifies a payment. This cannot be undone here.
        </p>
        {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => { setOpen(false); setError(null); }} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={submit} isLoading={busy}>Enrol</Button>
        </div>
      </Modal>
    </div>
  );
}
