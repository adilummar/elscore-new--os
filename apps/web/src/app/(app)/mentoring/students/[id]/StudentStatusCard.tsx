"use client";

import * as React from 'react';
import { MoreVertical } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { ActionMenu } from '../../ActionMenu';
import { mentoringApi } from '../../mentoring-client';
import { dateText } from '../../student-hub-view';
import { ACTION_LABELS, REASONS, StatusAction, StudentStatus, actionEffect, emptyStatusDraft, periodLine, statusBody, statusDraftProblem } from '../../student-status-view';

/**
 * Active, Paused or Stopped, with the reason, and the buttons to change it. The API sends only the buttons this person may use. A person who
 * can see the student but not change it sees the same status without buttons.
 *
 * Given children, Pause and Stop go in a small menu that the children place, and only Restart keeps a button of its own.
 */
export function StudentStatusCard({ activationId, onChanged, children }: { activationId: string; onChanged: () => void; children?: (menu: React.ReactNode) => React.ReactNode }) {
  const [data, setData] = React.useState<StudentStatus | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [action, setAction] = React.useState<StatusAction | null>(null);
  const load = React.useCallback(async () => {
    try {
      setData(await mentoringApi(`/mentoring/students/${activationId}/student-status`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The student status could not be loaded.');
    }
  }, [activationId]);
  React.useEffect(() => { void load(); }, [load]);

  if (error) return <>{children?.(null)}<p role="alert" className="border-t border-slate-100 px-5 py-2.5 text-sm text-red-700">{error} <button type="button" className="underline" onClick={() => void load()}>Try again</button></p></>;
  if (!data) return <>{children?.(null)}</>;
  const inMenu: StatusAction[] = children ? data.actions.filter((a) => a !== 'RESTART') : [];
  return (
    <>
      {children?.(inMenu.length > 0 && (
        <ActionMenu label="More actions" items={inMenu.map((a) => ({ key: a, label: ACTION_LABELS[a], danger: a === 'STOP' }))} onSelect={(a) => setAction(a as StatusAction)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
          <MoreVertical className="h-5 w-5" aria-hidden="true" />
        </ActionMenu>
      ))}
      <StatusSummary data={{ ...data, actions: data.actions.filter((a) => !inMenu.includes(a)) }} onAction={setAction} />
      {action && (
        <Modal isOpen onClose={() => setAction(null)} size="md">
          <StatusForm action={action} data={data} onCancel={() => setAction(null)}
            onSubmit={async (body) => { await mentoringApi(`/mentoring/students/${activationId}/student-status`, 'POST', body); setAction(null); await load(); onChanged(); }} />
        </Modal>
      )}
    </>
  );
}

export function StatusSummary({ data, onAction }: { data: StudentStatus; onAction: (a: StatusAction) => void }) {
  const c = data.current;
  const earlier = data.periods.filter((p) => p.id !== c?.id);
  // Active, with nothing to do and no history: the Active badge in the header already says it.
  if (!c && data.status === 'ACTIVATED' && data.actions.length === 0 && earlier.length === 0) return null;
  const tone = c?.kind === 'STOP' ? 'border-red-100 bg-red-50 text-red-900' : c ? 'border-amber-100 bg-amber-50 text-amber-900' : 'border-slate-100 bg-white text-slate-700';
  return (
    <section aria-label="Student status" className={`border-t px-5 py-3 text-sm ${tone}`} data-testid="student-status" data-status={data.status}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          {c ? (
            <>
              <p className="font-semibold">{c.kind === 'PAUSE' ? 'Paused' : 'Stopped'} since {dateText(c.from)}{c.byName ? ` by ${c.byName}` : ''}</p>
              <p className="break-words [overflow-wrap:anywhere]">Reason: {c.reason}{c.details ? `. ${c.details}` : ''}</p>
              {c.expectedReturnOn && <p>Expected back on {dateText(c.expectedReturnOn)}{c.expectedReturnOn < data.today ? '. This date has passed.' : ''}</p>}
            </>
          ) : data.status !== 'ACTIVATED' && <p>This student is being set up.</p>}
        </div>
        {data.actions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {data.actions.map((a) => <Button key={a} type="button" size="sm" className="min-h-11" variant={a === 'RESTART' ? 'primary' : 'outline'} onClick={() => onAction(a)}>{ACTION_LABELS[a]}</Button>)}
          </div>
        )}
      </div>
      {earlier.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer py-2 text-sm underline">Earlier pauses and stops ({earlier.length})</summary>
          <ul role="list" className="space-y-1">{earlier.map((p) => <li key={p.id} className="break-words [overflow-wrap:anywhere]">{periodLine(p)}</li>)}</ul>
        </details>
      )}
    </section>
  );
}

export function StatusForm({ action, data, onCancel, onSubmit }: { action: StatusAction; data: StudentStatus; onCancel: () => void; onSubmit: (body: unknown) => Promise<void> }) {
  const [draft, setDraft] = React.useState(emptyStatusDraft);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const problem = statusDraftProblem(action, draft, data.today);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(statusBody(action, draft));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'The status could not be changed.');
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4 text-sm" aria-label={ACTION_LABELS[action]} data-testid="student-status-form">
      <div>
        <h2 className="pr-10 text-lg font-semibold text-slate-900">{ACTION_LABELS[action]}</h2>
        <p className="mt-1 text-slate-700">{actionEffect(action, data.status)}</p>
      </div>
      {action !== 'RESTART' && (
        <label className="block"><span className="mb-1 block font-medium text-slate-800">Reason</span>
          <Select value={draft.reasonCode} onChange={(e) => setDraft({ ...draft, reasonCode: e.target.value })}>
            <option value="">Choose a reason</option>
            {REASONS[action].map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </Select>
        </label>
      )}
      <label className="block"><span className="mb-1 block font-medium text-slate-800">{action === 'RESTART' ? 'Note' : 'Details'} <span className="font-normal text-slate-600">{draft.reasonCode === 'OTHER' ? '(required)' : '(optional)'}</span></span>
        <textarea value={draft.details} maxLength={500} rows={3} onChange={(e) => setDraft({ ...draft, details: e.target.value })} className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" />
      </label>
      {action === 'PAUSE' && (
        <label className="block"><span className="mb-1 block font-medium text-slate-800">Expected back on <span className="font-normal text-slate-600">(optional)</span></span>
          <Input type="date" value={draft.expectedReturnOn} onChange={(e) => setDraft({ ...draft, expectedReturnOn: e.target.value })} />
          <span className="mt-1 block text-xs text-slate-600">For your information only. Classes start again when you restart the student.</span>
        </label>
      )}
      {action !== 'RESTART' && <p className="text-xs text-slate-600">The tutors are told that classes {action === 'PAUSE' ? 'are paused' : 'have stopped'}. They do not see the reason.</p>}
      {(error ?? (tried ? problem : null)) && <p role="alert" className="font-medium text-red-700">{error ?? problem}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" variant={action === 'STOP' ? 'danger' : 'primary'} isLoading={busy}>{ACTION_LABELS[action]}</Button>
      </div>
    </form>
  );
}
