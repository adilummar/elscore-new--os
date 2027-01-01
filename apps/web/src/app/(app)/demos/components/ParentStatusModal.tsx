'use client';

import * as React from 'react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { FamilyDemo, isSameDemo, parentChoices, ParentStatus, whyNotFor } from '@/lib/demo/parent-reply';
import { fmtIstDateTime } from '@/lib/time';

import { confirmParentMeeting, getFamilyDemos, markNoShowDemo, recordParentReply } from '../actions';
import { FamilyDemoTicks } from './FamilyDemoTicks';
import { plainError } from '@/lib/errors/plain-error';

const CHANNELS = [
  { id: 'WHATSAPP_CHAT', label: 'WhatsApp' },
  { id: 'PHONE_CALL', label: 'Phone call' },
  { id: 'EMAIL', label: 'Email' },
  { id: 'OTHER', label: 'Other' },
];

/** What the parent said about a demo, and about the family's other open demos when they are ticked: will join, no answer, another time, not coming, or did not join. */
export function ParentStatusModal({ isOpen, onClose, demo, onSuccess }: { isOpen: boolean; onClose: () => void; demo: any; onSuccess: () => void }) {
  const [status, setStatus] = React.useState<ParentStatus | null>(null);
  const [channel, setChannel] = React.useState('WHATSAPP_CHAT');
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [family, setFamily] = React.useState<FamilyDemo[]>([]);
  const [ticked, setTicked] = React.useState<string[]>([]);
  // The demo that was opened is already saved; only some of the others are left.
  const [mainSaved, setMainSaved] = React.useState(false);
  const mainId: string | undefined = demo?.booking?.id || demo?.id;

  React.useEffect(() => {
    if (!isOpen) return;
    setStatus(null);
    setChannel('WHATSAPP_CHAT');
    setNote('');
    setError(null);
    setFamily([]);
    setTicked([]);
    setMainSaved(false);
    if (!mainId) return;
    let current = true;
    getFamilyDemos(mainId).then((demos) => {
      if (current) setFamily(demos.filter((d) => !isSameDemo(d, [mainId, demo?.id])));
    });
    return () => { current = false; };
  }, [isOpen, demo?.id, mainId]);

  if (!isOpen || !demo) return null;

  const booking = demo.booking ?? demo;
  const scheduledAt = demo.scheduledAt || booking.scheduledDate;
  const choices = parentChoices({
    scheduledAt,
    operationalStage: demo.operationalStage || booking.operationalStage,
    parentConfirmedAt: demo.parentConfirmedAt || booking.parentConfirmedAt,
  });
  const subject = demo.subject?.name || (booking.sessions || []).map((s: any) => s.subject?.name).filter(Boolean).join(', ');
  const student = [demo.student?.firstName, demo.student?.lastName].filter(Boolean).join(' ') || demo.studentName;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status) return setError('Choose what the parent said.');
    setSaving(true);
    setError(null);
    const text = note.trim();
    const saveOne = (bookingId: string, demoId: string): Promise<{ success: boolean; error?: string }> => (
      status === 'CONFIRMED'
        ? confirmParentMeeting(bookingId, { confirmationChannel: channel, confirmationNotes: text || undefined })
        : status === 'NO_SHOW'
          ? markNoShowDemo(demoId, { reason: text || 'Student did not join' })
          : recordParentReply(bookingId, { reply: status, note: text || undefined })
    ).catch((err) => ({ success: false, error: plainError(err, 'Not saved. Try again.') }));

    if (!mainSaved) {
      const res = await saveOne(demo.booking?.id || demo.id, booking.legacyDemoId || demo.id);
      if (!res.success) {
        setSaving(false);
        return setError(res.error || 'Not saved. Try again.');
      }
      setMainSaved(true);
    }
    // One after the other: each demo is its own record, and a refused one must not undo the rest.
    const left: string[] = [];
    let problem = '';
    for (const other of family.filter((d) => ticked.includes(d.id) && !whyNotFor(status, d))) {
      const res = await saveOne(other.id, other.legacyDemoId || other.id);
      if (!res.success) {
        left.push(other.id);
        problem = problem || `${other.studentName}, ${other.subject}: ${res.error || 'Not saved. Try again.'}`;
      }
    }
    setSaving(false);
    if (left.length === 0) return onSuccess();
    setTicked(left);
    setFamily((all) => all.filter((d) => left.includes(d.id)));
    setError(`The other demos are saved. ${problem}`);
  };
  // After a partly saved answer, closing still refreshes the page behind.
  const close = mainSaved ? onSuccess : onClose;

  return (
    <Modal isOpen={isOpen} onClose={close} size="md">
      <form onSubmit={save} className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Parent status</h2>
        <p className="text-sm text-slate-600">{[student, subject, scheduledAt && fmtIstDateTime(scheduledAt)].filter(Boolean).join(', ')}</p>

        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-medium text-slate-800">What did the parent say?</legend>
          {choices.map((c) => (
            <label
              key={c.value}
              className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm ${
                c.blocked ? 'border-slate-200 bg-slate-50 text-slate-500' : status === c.value ? 'cursor-pointer border-brand-600 bg-brand-50 text-slate-900' : 'cursor-pointer border-slate-200 text-slate-800 hover:bg-slate-50'
              }`}
            >
              <input type="radio" name="parent-status" value={c.value} checked={status === c.value} disabled={Boolean(c.blocked) || mainSaved} onChange={() => { setStatus(c.value); setError(null); }} className="h-4 w-4 accent-brand-600" />
              <span>{c.label}{c.blocked && <span className="text-xs"> ({c.blocked})</span>}</span>
            </label>
          ))}
        </fieldset>

        {status && !(mainSaved && ticked.length === 0) && (
          <FamilyDemoTicks title="Same answer for these demos too?" demos={family} ticked={ticked} blocked={(d) => whyNotFor(status, d)} disabled={saving} onChange={setTicked} />
        )}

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
          <Button type="button" variant="outline" onClick={close} disabled={saving}>Close</Button>
          <Button type="submit" isLoading={saving}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
