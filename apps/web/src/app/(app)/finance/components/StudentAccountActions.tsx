'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import { hoursLabel } from '@/lib/finance/format';

import { createHourExceptionAction, runHourAlertsAction } from '../actions';
import { Field, FormError, inputClass } from './FormBits';

/** Checks every student's hours and sends any alert that has not been sent yet. */
export function RunAlertsButton() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function run() {
    setBusy(true);
    setMessage(null);
    setError(null);
    const result = await runHourAlertsAction();
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setMessage(
      result.data.alertsSent === 0
        ? `Checked ${result.data.checked} students. Nothing new to alert.`
        : `Checked ${result.data.checked} students and sent ${result.data.alertsSent} alert${result.data.alertsSent === 1 ? '' : 's'}.`,
    );
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="outline" isLoading={busy} onClick={run}>Check all for alerts</Button>
      {message && <p role="status" className="text-xs text-slate-500">{message}</p>}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

/** Marks excess hours as not chargeable, up to what no bill covers. */
export function RecordExceptionButton({ studentId, uncovered }: { studentId: string; uncovered: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [hours, setHours] = React.useState(uncovered);
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(hours);
    if (!(n > 0) || !/^\d{1,5}(\.\d{1,2})?$/.test(hours.trim())) return setError('Enter the hours like 1.5');
    if (n > Number(uncovered)) return setError(`Only ${hoursLabel(uncovered)} uncovered`);
    if (!reason.trim()) return setError('Say why these hours are not chargeable');
    setBusy(true);
    setError(null);
    const result = await createHourExceptionAction(studentId, { hours: hours.trim(), reason: reason.trim() });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setOpen(false);
    setReason('');
    router.refresh();
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>Not chargeable</Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form onSubmit={submit} className="space-y-4 p-1" noValidate>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Mark hours as not chargeable</h2>
            <p className="mt-1 text-sm text-slate-500">
              Use this for complimentary or exceptional hours. It is recorded with your name, and the parent is not billed for them. {hoursLabel(uncovered)} uncovered right now.
            </p>
          </div>
          <Field label="Hours">
            <input className={inputClass} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} autoFocus />
          </Field>
          <Field label="Reason">
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Make-up classes for a tutor absence" />
          </Field>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" isLoading={busy}>Record</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
