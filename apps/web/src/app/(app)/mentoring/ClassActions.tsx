"use client";

import * as React from 'react';
import { CalendarClock, ClipboardList, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';

import { FollowUps } from './ClassWorkspaceExtras';
import { classActions } from './class-stepper-view';
import { Banner } from './mentoring-ui';
import { PopUp } from './PopUp';
import { longDayLabel } from './timetable-view';
import { timeLabel } from './class-view';
import { call } from './workspace-api';
import type { WorkspaceData } from './workspace-view';

type Run = (label: string, fn: () => Promise<unknown>, done: string, then?: () => void) => void;
type Open = 'follow-up' | 'cancel' | null;

/** What the Mentor can do with the whole class, at the top of its page on every step. Each button opens a pop-up. */
export function ClassActions({ w, classKey, busy, canWork, error, run, onReschedule }: { w: WorkspaceData; classKey: string; busy: boolean; canWork: boolean; /** Why the last action failed. Shown in the pop-up too, because it covers the page. */ error: string | null; run: Run; onReschedule: () => void }) {
  const [open, setOpen] = React.useState<Open>(null);
  const [reason, setReason] = React.useState('');
  /** An error from before the pop-up was opened does not belong in it. */
  const [tried, setTried] = React.useState(false);
  const can = classActions(w, canWork);
  const items = w.review.followUps ?? [];
  const show = (k: Open) => { setTried(false); setReason(''); setOpen(k); };
  const close = () => setOpen(null);
  const act: Run = (label, fn, done) => { setTried(true); run(label, fn, done, close); };
  if (!can.followUp && !can.reschedule && !can.cancel) return null;
  return (
    <div role="group" aria-label="Class actions" className="mb-4 flex flex-wrap justify-end gap-2" data-testid="class-actions">
      {can.followUp && <Button type="button" size="sm" variant="outline" onClick={() => show('follow-up')}><ClipboardList className="mr-1.5 h-4 w-4" aria-hidden="true" />Follow up{items.length > 0 ? ` (${items.length})` : ''}</Button>}
      {can.reschedule && <Button type="button" size="sm" variant="outline" onClick={onReschedule}><CalendarClock className="mr-1.5 h-4 w-4" aria-hidden="true" />Reschedule</Button>}
      {can.cancel && <Button type="button" size="sm" variant="outline" className="text-red-700" onClick={() => show('cancel')}><X className="mr-1.5 h-4 w-4" aria-hidden="true" />Cancel class</Button>}

      <PopUp id="follow-up" title="Follow up" open={open === 'follow-up'} onClose={close}>
        {tried && error && <Banner tone="error">{error}</Banner>}
        <FollowUps role="MENTOR" classKey={classKey} items={items} busy={busy} canWork={canWork} run={act} />
      </PopUp>

      <PopUp id="cancel-class" title="Cancel this class?" open={open === 'cancel'} onClose={close}>
        {tried && error && <Banner tone="error">{error}</Banner>}
        <p className="text-sm text-slate-700">{longDayLabel(w.class.date)}, {timeLabel(w.class)}. The tutor is told.</p>
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-800">Reason</span><textarea className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>Keep class</Button>
          <Button type="button" disabled={busy} blockedReason={!reason.trim() && 'Write a reason first.'} onClick={() => act('cancel', () => call('MENTOR', `/${classKey}/cancel`, 'POST', { reason: reason.trim() }), 'The class is cancelled. The tutor was told.')}>Cancel class</Button>
        </div>
      </PopUp>
    </div>
  );
}
