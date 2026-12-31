'use client';

import * as React from 'react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { parentChoices, ParentStatus } from '@/lib/demo/parent-reply';
import { fmtIstDateTime } from '@/lib/time';

import { confirmParentMeeting, markNoShowDemo, recordParentReply } from '../actions';
import { plainError } from '@/lib/errors/plain-error';

const CHANNELS = [
  { id: 'WHATSAPP_CHAT', label: 'WhatsApp' },
  { id: 'PHONE_CALL', label: 'Phone call' },
  { id: 'EMAIL', label: 'Email' },
  { id: 'OTHER', label: 'Other' },
];

/** What the parent said about one demo: will join, no answer, another time, not coming, or did not join. */
export function ParentStatusModal({ isOpen, onClose, demo, onSuccess }: { isOpen: boolean; onClose: () => void; demo: any; onSuccess: () => void }) {
  const [status, setStatus] = React.useState<ParentStatus | null>(null);
  const [channel, setChannel] = React.useState('WHATSAPP_CHAT');
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!isOpen) return;
    setStatus(null);
    setChannel('WHATSAPP_CHAT');
    setNote('');
    setError(null);
  }, [isOpen, demo?.id]);

  if (!isOpen || !demo) return null;

  const booking = demo.booking ?? demo;
  const scheduledAt = demo.scheduledAt || booking.scheduledDate;
  const choices = parentChoices({
    scheduledAt,
    operationalStage: demo.operationalStage || booking.operationalStage,
    parentConfirmedAt: demo.parentConfirmedAt || booking.parentConfirmedAt,
  });
  const student = [demo.student?.firstName, demo.student?.lastName].filter(Boolean).join(' ') || demo.studentName;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status) return setError('Choose what the parent said.');
    setSaving(true);
    setError(null);
    const text = note.trim();
    const res = await (
      status === 'CONFIRMED'
        ? confirmParentMeeting(demo.booking?.id || demo.id, { confirmationChannel: channel, confirmationNotes: text || undefined })
        : status === 'NO_SHOW'
          ? markNoShowDemo(booking.legacyDemoId || demo.id, { reason: text || 'Student did not join' })
          : recordParentReply(demo.booking?.id || demo.id, { reply: status, note: text || undefined })
    ).catch((err) => ({ success: false, error: plainError(err, 'Not saved. Try again.') }));
    setSaving(false);
    if (res.success) onSuccess();
    else setError(res.error || 'Not saved. Try again.');
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="md">
      <form onSubmit={save} className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Parent status</h2>
        <p className="text-sm text-slate-600">{[student, scheduledAt && fmtIstDateTime(scheduledAt)].filter(Boolean).join(', ')}</p>

        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-medium text-slate-800">What did the parent say?</legend>
          {choices.map((c) => (
            <label
              key={c.value}
              className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm ${
                c.blocked ? 'border-slate-200 bg-slate-50 text-slate-500' : status === c.value ? 'cursor-pointer border-brand-600 bg-brand-50 text-slate-900' : 'cursor-pointer border-slate-200 text-slate-800 hover:bg-slate-50'
              }`}
            >
              <input type="radio" name="parent-status" value={c.value} checked={status === c.value} disabled={Boolean(c.blocked)} onChange={() => { setStatus(c.value); setError(null); }} className="h-4 w-4 accent-brand-600" />
              <span>{c.label}{c.blocked && <span className="text-xs"> ({c.blocked})</span>}</span>
            </label>
          ))}
        </fieldset>

        {status === 'CONFIRMED' && (
          <label className="block text-sm font-medium text-slate-800">
            Confirmed by
            <select value={channel} onChange={(e) => setChannel(e.target.value)} className="mt-1 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
              {CHANNELS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        )}

        <label className="block text-sm font-medium text-slate-800">
          Note (optional)
          <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={status === 'NEW_TIME' ? 'Which time suits them?' : undefined} className="mt-1 block w-full rounded-lg border border-slate-300 p-3 text-sm font-normal" />
        </label>

        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Close</Button>
          <Button type="submit" isLoading={saving}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
