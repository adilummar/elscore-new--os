'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Flag } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { formatDate, formatMoney } from '@/lib/finance/format';
import type { Currency, Statement, StatementLine, Suggestion } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

import { confirmMatchesAction, lineActionAction, statementWorkflowAction } from '../actions';
import { Field, FormError, inputClass } from './FormBits';

const MISSING_CATEGORIES = [
  { value: 'BANK_FEE', label: 'Bank fee' },
  { value: 'INTEREST', label: 'Interest' },
  { value: 'OTHER', label: 'Other' },
];

interface Props {
  statement: Statement;
  suggestions: Suggestion[];
  currency: Currency;
  currentUserId: string;
  can: { manage: boolean; recordMissing: boolean; adjust: boolean; approve: boolean };
}

type Panel = { lineId: string; kind: 'missing' | 'flag' | 'adjust' } | null;

export function StatementWorkspace({ statement, suggestions, currency, currentUserId, can }: Props) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [panel, setPanel] = React.useState<Panel>(null);
  const [panelText, setPanelText] = React.useState('');
  const [category, setCategory] = React.useState('BANK_FEE');
  const [chosen, setChosen] = React.useState<Record<string, string>>({});
  const [returnNote, setReturnNote] = React.useState('');
  const [returning, setReturning] = React.useState(false);

  const editable = statement.status === 'IN_PROGRESS' && can.manage;
  const byLine = React.useMemo(() => new Map(suggestions.map((s) => [s.lineId, s])), [suggestions]);
  const { summary } = statement;

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setBusy(key);
    setError(null);
    const result = await fn();
    setBusy(null);
    if (!result.ok) {
      setError(result.error ?? 'Something went wrong. Try again.');
      return;
    }
    after?.();
    router.refresh();
  }

  const acceptable = suggestions.filter((s) => s.suggestedEntryId);
  const matchOne = (line: StatementLine) => {
    const entryId = chosen[line.id] ?? byLine.get(line.id)?.suggestedEntryId;
    if (!entryId) return;
    void run(`match-${line.id}`, () => confirmMatchesAction(statement.id, [{ lineId: line.id, entryId }]));
  };
  const lineAction = (line: StatementLine, action: 'unmatch' | 'flag' | 'record-missing' | 'adjust', body?: Record<string, string>) =>
    run(`${action}-${line.id}`, () => lineActionAction(statement.id, line.id, action, body), () => {
      setPanel(null);
      setPanelText('');
    });

  const diffZero = Number(summary.difference) === 0;
  const submitHint = summary.unresolvedLines > 0
    ? `${summary.unresolvedLines} item${summary.unresolvedLines === 1 ? '' : 's'} still to sort out`
    : !diffZero
      ? `Balance is still off by ${formatMoney(summary.difference, currency)}`
      : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Matched" value={`${summary.matchedLines} of ${summary.totalLines}`} tone={summary.unresolvedLines === 0 ? 'good' : 'plain'} />
        <Tile label="Left to explain" value={formatMoney(summary.difference, currency)} tone={diffZero ? 'good' : 'warn'} />
        <Tile
          label="Recorded, not at the bank yet"
          value={String(summary.outstandingSystemEntries)}
          hint={summary.outstandingSystemEntries > 0 ? `${formatMoney(summary.outstandingSystemNet, currency)} carried forward` : undefined}
          tone="plain"
        />
      </div>

      {statement.reviewNote && statement.status === 'IN_PROGRESS' && (
        <div role="status" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">Sent back for changes</p>
          <p className="mt-0.5">{statement.reviewNote}</p>
        </div>
      )}

      <FormError message={error} />

      {editable && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">
            {acceptable.length > 0 ? `${acceptable.length} suggested match${acceptable.length === 1 ? '' : 'es'} ready to confirm` : 'No automatic suggestions for what is left'}
          </p>
          <div className="flex gap-2">
            {acceptable.length > 1 && (
              <Button
                variant="outline"
                isLoading={busy === 'accept-all'}
                onClick={() =>
                  run('accept-all', () =>
                    confirmMatchesAction(statement.id, acceptable.map((s) => ({ lineId: s.lineId, entryId: s.suggestedEntryId as string }))),
                  )
                }
              >
                Accept all suggestions
              </Button>
            )}
          </div>
        </div>
      )}

      <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-surface">
        {statement.lines.map((line) => {
          const suggestion = byLine.get(line.id);
          const candidates = suggestion?.candidates ?? [];
          const open = panel?.lineId === line.id ? panel.kind : null;
          const incoming = line.direction === 'MONEY_IN';
          return (
            <li key={line.id} className="px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900">{line.description}</p>
                  <p className="text-xs text-slate-500">
                    {formatDate(line.lineDate)}
                    {line.reference && ` · ${line.reference}`}
                  </p>
                </div>
                <p className={cn('whitespace-nowrap text-sm font-medium', incoming ? 'text-brand-700' : 'text-slate-900')}>
                  {incoming ? '+' : '−'}
                  {formatMoney(line.amount, currency)}
                </p>
              </div>

              {line.matchStatus === 'MATCHED' && (
                <div className="mt-2 flex items-center justify-between gap-3 text-sm">
                  <span className="inline-flex items-center gap-1.5 text-brand-700">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Matched to {line.matchedEntry?.businessId} · {line.matchedEntry?.description}
                  </span>
                  {editable && (
                    <Button size="sm" variant="ghost" isLoading={busy === `unmatch-${line.id}`} onClick={() => lineAction(line, 'unmatch')}>
                      Undo
                    </Button>
                  )}
                </div>
              )}

              {line.matchStatus !== 'MATCHED' && (
                <div className="mt-2 space-y-2">
                  {line.matchStatus === 'DIFFERENCE' && (
                    <p className="inline-flex items-center gap-1.5 text-sm text-amber-800">
                      <Flag className="h-4 w-4" aria-hidden="true" />
                      Difference{line.note ? `: ${line.note}` : ''}
                    </p>
                  )}

                  {editable && (
                    <div className="flex flex-wrap items-center gap-2">
                      {candidates.length > 0 ? (
                        <>
                          <select
                            aria-label={`Entry to match with row ${line.rowNumber}`}
                            className={cn(inputClass, 'h-9 max-w-xs')}
                            value={chosen[line.id] ?? suggestion?.suggestedEntryId ?? candidates[0].entryId}
                            onChange={(e) => setChosen((c) => ({ ...c, [line.id]: e.target.value }))}
                          >
                            {candidates.map((c) => (
                              <option key={c.entryId} value={c.entryId}>
                                {c.businessId} · {c.description} · {formatDate(c.entryDate)}
                              </option>
                            ))}
                          </select>
                          <Button size="sm" isLoading={busy === `match-${line.id}`} onClick={() => matchOne(line)}>Match</Button>
                        </>
                      ) : (
                        <span className="text-sm text-slate-500">Nothing recorded for this yet</span>
                      )}
                      {can.recordMissing && (
                        <Button size="sm" variant="outline" onClick={() => setPanel({ lineId: line.id, kind: 'missing' })}>Add to books</Button>
                      )}
                      {line.matchStatus !== 'DIFFERENCE' && (
                        <Button size="sm" variant="ghost" onClick={() => setPanel({ lineId: line.id, kind: 'flag' })}>Flag</Button>
                      )}
                      {can.adjust && (
                        <Button size="sm" variant="ghost" onClick={() => setPanel({ lineId: line.id, kind: 'adjust' })}>Write off</Button>
                      )}
                    </div>
                  )}

                  {open === 'missing' && (
                    <div className="space-y-3 rounded-md bg-slate-50 p-3">
                      <p className="text-sm text-slate-600">The bank shows this but it was never recorded. Adding it records the amount on {formatDate(line.lineDate)} and matches it.</p>
                      <Field label="What is it?">
                        <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
                          {MISSING_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                        </select>
                      </Field>
                      <Field label="Proof" hint="Optional. Where the statement or notice is kept.">
                        <input className={inputClass} value={panelText} onChange={(e) => setPanelText(e.target.value)} />
                      </Field>
                      <PanelButtons
                        busy={busy === `record-missing-${line.id}`}
                        confirm="Add and match"
                        onCancel={() => setPanel(null)}
                        onConfirm={() => lineAction(line, 'record-missing', { category, ...(panelText.trim() ? { evidenceRef: panelText.trim() } : {}) })}
                      />
                    </div>
                  )}

                  {open === 'flag' && (
                    <div className="space-y-3 rounded-md bg-slate-50 p-3">
                      <Field label="What needs a look?">
                        <input className={inputClass} value={panelText} onChange={(e) => setPanelText(e.target.value)} placeholder="Asking the bank about this charge" autoFocus />
                      </Field>
                      <PanelButtons
                        busy={busy === `flag-${line.id}`}
                        confirm="Flag it"
                        blockedReason={!panelText.trim() && 'Write a reason first.'}
                        onCancel={() => setPanel(null)}
                        onConfirm={() => lineAction(line, 'flag', { note: panelText.trim() })}
                      />
                    </div>
                  )}

                  {open === 'adjust' && (
                    <div className="space-y-3 rounded-md bg-slate-50 p-3">
                      <p className="text-sm text-slate-600">A write-off records this amount as an approved adjustment, so it is kept in the audit trail.</p>
                      <Field label="Reason">
                        <input className={inputClass} value={panelText} onChange={(e) => setPanelText(e.target.value)} placeholder="Bank confirmed small charge" autoFocus />
                      </Field>
                      <PanelButtons
                        busy={busy === `adjust-${line.id}`}
                        confirm="Write off"
                        blockedReason={!panelText.trim() && 'Write a reason first.'}
                        onCancel={() => setPanel(null)}
                        onConfirm={() => lineAction(line, 'adjust', { reason: panelText.trim() })}
                      />
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {statement.status === 'IN_PROGRESS' && can.manage && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {submitHint && <p className="text-sm text-slate-500">{submitHint}</p>}
          <Button
            isLoading={busy === 'submit'}
            disabled={!summary.readyToSubmit}
            onClick={() => run('submit', () => statementWorkflowAction(statement.id, 'submit'))}
          >
            Send for review
          </Button>
        </div>
      )}

      {statement.status === 'PENDING_REVIEW' && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-surface p-4">
          <p className="text-sm font-medium text-slate-900">Waiting for review</p>
          {can.approve && statement.preparedBy !== currentUserId ? (
            <>
              <p className="text-sm text-slate-500">Closing locks this period. Nothing can be recorded on or before {formatDate(statement.periodEnd)} afterwards.</p>
              {returning ? (
                <div className="space-y-3">
                  <Field label="What should change?">
                    <input className={inputClass} value={returnNote} onChange={(e) => setReturnNote(e.target.value)} autoFocus />
                  </Field>
                  <PanelButtons
                    busy={busy === 'return'}
                    confirm="Send back"
                    blockedReason={!returnNote.trim() && 'Write what should change first.'}
                    onCancel={() => setReturning(false)}
                    onConfirm={() => run('return', () => statementWorkflowAction(statement.id, 'return', returnNote.trim()))}
                  />
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button isLoading={busy === 'approve'} onClick={() => run('approve', () => statementWorkflowAction(statement.id, 'approve'))}>
                    Approve and close period
                  </Button>
                  <Button variant="outline" onClick={() => setReturning(true)}>Send back</Button>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-slate-500">
              {can.approve ? 'You prepared this one, so someone else needs to close it.' : 'A Finance Manager will review and close this period.'}
            </p>
          )}
        </div>
      )}

      {statement.status === 'CLOSED' && (
        <p className="inline-flex items-center gap-2 text-sm text-brand-700">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          This period is closed and locked.
        </p>
      )}
    </div>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone: 'good' | 'warn' | 'plain' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cn('mt-1 text-xl font-semibold', tone === 'good' && 'text-brand-700', tone === 'warn' && 'text-amber-700', tone === 'plain' && 'text-slate-900')}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function PanelButtons({
  busy,
  confirm,
  blockedReason,
  onCancel,
  onConfirm,
}: {
  busy: boolean;
  confirm: string;
  blockedReason?: string | false;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="flex gap-2">
      <Button size="sm" isLoading={busy} blockedReason={blockedReason} onClick={onConfirm}>{confirm}</Button>
      <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
    </div>
  );
}
