"use client";

import * as React from 'react';

import { Button } from '@/components/ui/Button';

import type { TutorTools } from '../../tutor-types';

/**
 * The student's Google Meet link: one link for every subject, and required. Only the assigned Mentor can change it (the server checks again);
 * everyone else sees it as a link. `saverRef` lets the section's verify button save a pasted link that was not saved yet.
 */
export function StudentMeetLink({ tools, saverRef }: { tools: TutorTools; saverRef?: React.MutableRefObject<(() => Promise<void>) | null> }) {
  const link = tools.meetLink ?? '';
  const [value, setValue] = React.useState(link);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { setValue(link); }, [link]);
  const editable = Boolean(tools.canEditMeetLink && tools.setMeetLink);
  const changed = value.trim() !== link;
  if (saverRef) saverRef.current = editable && changed && value.trim() ? async () => { await tools.setMeetLink?.(value.trim()); } : null;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await tools.setMeetLink?.(value.trim());
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The link could not be saved.');
    }
    setBusy(false);
  };
  return (
    <div className={`mt-4 rounded-lg border p-4 ${link ? 'border-slate-200 bg-white' : 'border-amber-300 bg-amber-50'}`} data-testid="student-meet-link">
      {editable ? (
        <>
          <label htmlFor="student-meet-link" className="block text-sm font-semibold text-slate-900">Google Meet link <span className="font-medium text-amber-800">(required)</span></label>
          <div className="mt-2 flex flex-wrap gap-2">
            <input id="student-meet-link" type="url" inputMode="url" required value={value} placeholder="https://meet.google.com/abc-defg-hij" onChange={(e) => setValue(e.target.value)} aria-invalid={error ? true : undefined}
              className="min-w-[14rem] flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500" />
            <Button type="button" size="sm" variant="outline" disabled={busy} blockedReason={(!value.trim() || !changed) && 'Paste a new link to save.'} onClick={save}>Save link</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm font-semibold text-slate-900">Google Meet link</p>
          {link ? <a href={link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block break-all text-sm font-medium text-brand-700 underline">{link}</a> : <p className="mt-1 text-sm font-medium text-amber-800">Not added yet</p>}
        </>
      )}
      {error && <p role="alert" className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
