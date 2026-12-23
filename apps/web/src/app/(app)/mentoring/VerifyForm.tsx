"use client";

import * as React from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import type { ClassItem } from './class-view';

const AREA = 'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50';

// ─── Verifying ───────────────────────────────────────────────────────────────────────────────────────────────────
export const VERIFIABLE = ['SCHEDULED', 'RESCHEDULED', 'RETURNED_FOR_CORRECTION', 'AWAITING_MENTOR_VERIFICATION'];
export interface VerifyInput { conducted: boolean; verifiedMinutes: number | null; reason: string }
export const payloadOfVerify = (v: VerifyInput) => ({ conducted: v.conducted, ...(v.conducted && v.verifiedMinutes !== null ? { verifiedMinutes: v.verifiedMinutes } : {}), ...(v.reason.trim() ? { reason: v.reason.trim() } : {}) });

export const stageList = (labels: readonly string[]) => (labels.length < 2 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`);

/** Shown in place of the verify form until the first three stages are done. `href` is the class page, for screens without the steps. */
export function VerifyLocked({ missing, href }: { missing: string[]; href?: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="verify-locked">
      <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p>Finish {stageList(missing)} first. Then you can verify this class.{href && <> <a className="font-medium underline" href={href}>Open the class steps</a></>}</p>
    </div>
  );
}

/** Closes a class that did not take place. It does not wait for the stages: what they ask for never happened. */
export function NotHeldForm({ c, busy = false, onVerify }: { c: Pick<ClassItem, 'update'>; busy?: boolean; onVerify: (v: VerifyInput) => void }) {
  const [reason, setReason] = React.useState('');
  const needsReason = c.update?.conducted !== false;
  return (
    <details className="rounded-md border border-slate-200 bg-white p-3 text-sm" data-testid="not-held-form">
      <summary className="cursor-pointer font-medium text-slate-800">The class did not take place</summary>
      <div className="mt-2 space-y-2">
        <p className="text-slate-600">This closes the class. No minutes are counted and the other steps are not needed.</p>
        <label className="block"><span className="mb-1 block font-medium text-slate-700">Why did it not take place? {needsReason && <span className="text-red-600">required</span>}</span><textarea className={AREA} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <Button type="button" size="sm" variant="outline" isLoading={busy} disabled={busy || (needsReason && !reason.trim())} onClick={() => onVerify({ conducted: false, verifiedMinutes: null, reason })}>Confirm class not conducted</Button>
      </div>
    </details>
  );
}

/**
 * The Mentor's decision on a class: whether it took place and for how many minutes. It does not wait for the tutor,
 * only for the Mentor's own first three stages (VerifyLocked is shown until then). When the tutor
 * reported, their answer is the default, and a different answer needs a reason, as it does when the Mentor says a class did not take place.
 */
export function VerifyForm({ c, busy = false, onVerify }: { c: Pick<ClassItem, 'update' | 'scheduledMinutes' | 'blockers'>; busy?: boolean; onVerify: (v: VerifyInput) => void }) {
  const u = c.update;
  const [took, setTook] = React.useState(u ? u.conducted !== false : true);
  const [minutes, setMinutes] = React.useState(String(u?.conducted && u.actualMinutes != null ? u.actualMinutes : c.scheduledMinutes));
  const [reason, setReason] = React.useState('');
  const n = Number(minutes);
  const badMinutes = took && (!Number.isInteger(n) || n <= 0 || n > 720);
  const needsReason = u ? took !== !!u.conducted || (took && u.actualMinutes != null && n !== u.actualMinutes) : !took;
  const name = React.useId();
  return (
    <div className="space-y-2 rounded-md bg-slate-50 p-3" data-testid="verify-form">
      {!u && <p className="text-sm text-slate-700">The tutor has not reported this class. You can still verify it: your answer is what counts.</p>}
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="mb-1 font-medium text-slate-700">Did the class take place?</legend>
        <label className="flex items-center gap-1.5"><input type="radio" name={name} checked={took} onChange={() => setTook(true)} />Yes</label>
        <label className="flex items-center gap-1.5"><input type="radio" name={name} checked={!took} onChange={() => setTook(false)} />No</label>
      </fieldset>
      <div className="grid gap-2 sm:grid-cols-2">
        {took && <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Verified minutes</span><Input type="number" min={1} max={720} value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-invalid={badMinutes} /></label>}
        {needsReason && <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">{u ? 'Why does it differ from the tutor?' : 'Why did it not take place?'} <span className="text-red-600">required</span></span><textarea className={AREA} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      </div>
      {badMinutes && <p className="text-xs text-red-700">Enter the minutes as a whole number from 1 to 720.</p>}
      {(c.blockers ?? []).length > 0 && took && <p className="text-xs text-slate-600">Verifying makes the class consumed now. The tutor&apos;s pay waits until they finish their steps.</p>}
      <Button type="button" size="sm" isLoading={busy} disabled={busy || badMinutes || (needsReason && !reason.trim())} onClick={() => onVerify({ conducted: took, verifiedMinutes: took ? n : null, reason })}>{took ? 'Verify class' : 'Confirm class not conducted'}</Button>
    </div>
  );
}
